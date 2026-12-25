const os = require('os')
const path = require('path')

const util = require('util')

const acorn = require('acorn')
const walk = require('acorn-walk')
const fs = require('fs-extra')
const { JSDOM } = require('jsdom')

const tar = require('tar')

const settings = require('../config')

const aws = require('./aws')
const events = require('./events')
const mastodon = require('./mastodon')
const npmNodes = require('./nodes')
const npm = require('./npm')
const ratings = require('./ratings')
const scorecard = require('./scorecard')

const NODE_DIR = path.join(os.tmpdir(), 'flow-library')
fs.ensureDirSync(NODE_DIR)

// Used by npm in place of the readme if there was not one when the module was published
const NO_README = 'ERROR: No README data found!'
// The same limit as npm applies
const MAX_README_LENGTH = 64 * 1024

let blockList = []
if (settings.modules && settings.modules.block && Array.isArray(settings.modules.block)) {
    blockList = settings.modules.block
}

async function getLatestVersion (name, knownVersion) {
    if (blockList.indexOf(name) !== -1) {
        throw new Error(name + ' : on the block list. Contact team@nodered.org for more information')
    }
    const info = await npm.getModuleInfo(name)
    if (knownVersion && info['dist-tags']?.latest === knownVersion && !process.env.FORCE_UPDATE) {
        // Already handled this version
        return Promise.resolve(null)
    }
    return new Promise((resolve, reject) => {
        try {
            const nodePath = path.join(NODE_DIR, name)
            if (!Object.prototype.hasOwnProperty.call(info, ['dist-tags'])) {
                console.log(name, 'no stable')
                return reject(new Error(name + ': no stable published version'))
            }
            const latest = info['dist-tags'].latest

            const keywords = info.versions[latest].keywords || []
            if (keywords.indexOf('node-red') === -1) {
                return reject(new Error(name + '@' + latest + ": missing 'node-red' keyword"))
            }
            // FIX for when dist-tags contains versions with '.' in them that mongo
            // cannot store
            info['dist-tags'] = { latest }
            const tarballUrl = info.versions[latest].dist.tarball
            const tarfile = path.join(nodePath, path.basename(tarballUrl))

            info.deprecated = info.versions[latest].deprecated || false

            const packagePath = path.join(nodePath, 'package')
            async function completeUpdate () {
                console.log(name, 'completeUpgrade done')
                delete info.versions
                let moduleInfo
                let failed = false
                try {
                    moduleInfo = await examineModule(name)
                } catch (err) {
                    failed = true
                    events.add({
                        action: 'reject',
                        module: name,
                        version: latest,
                        message: err.toString()
                    })
                    return reject(new Error(name + ': ' + err.toString()))
                } finally {
                    try {
                        if (failed) {
                            fs.removeSync(nodePath)
                        }
                    } catch (err2) {}
                }
                if (!moduleInfo) {
                    console.log(name, 'missing node-red property')
                    return reject(new Error(name + ': no node-red property in package.json'))
                }
                info.types = moduleInfo.types
                delete moduleInfo.types
                info.versions = { latest: JSON.stringify(moduleInfo) }
                info.time = {
                    modified: info.time.modified,
                    created: info.time.created,
                    latest: info.time[latest]
                }
                if (info.repository?.url?.indexOf('https://github.com/node-red/') === 0) {
                    info.official = true
                }
                // npm does not provide the readme for every module that has one
                if (!info.readme || info.readme === NO_README) {
                    info.readme = await getReadme(packagePath) || info.readme
                }
                if (info.readme === NO_README) {
                    events.add({
                        action: 'reject',
                        module: name,
                        version: latest,
                        message: 'Missing README'
                    })
                    return reject(new Error(name + ': missing README'))
                }

                // FIX for node-red-contrib-idm - their 'users' field contains a '.' which
                // mongo doesn't like. As we don't use it, just delete the field.
                delete info.users
                console.log(name, 'completeUpgrade done')
                resolve(info)
            }
            if (fs.existsSync(tarfile)) {
                // Force update ...
                if (process.env.FORCE_UPDATE) {
                    return completeUpdate().catch(reject)
                }
                console.log(name, 'tarball exists - resolve null')
                return resolve(null)
            } else {
                fs.ensureDirSync(nodePath)
                fs.removeSync(packagePath)
                fs.ensureDirSync(packagePath)

                console.log(name, 'getting tarball', tarfile)

                npm.downloadFile(tarballUrl, tarfile).then(function () {
                    console.log(name, 'finished getting tarball, extracting to', packagePath)
                    return extractTarball(tarfile, packagePath)
                }).then(function () {
                    console.log(name, 'finished extracting')
                    return completeUpdate()
                }).catch(reject)
            }
        } catch (err) {
            console.log(name, 'ERR1', err.toString())
            // An unexpected error, so do not assume there is a problem with the module
            err.doNotRemove = true
            reject(err)
        }
    })
}

/**
 * Get the contents of the README file in a package
 * @param {String} packagePath the directory the package has been extracted to
 * @returns {Promise<String>} an empty string if there is no README
 */
async function getReadme (packagePath) {
    const entries = await fs.readdir(packagePath, { withFileTypes: true })
    const files = entries.filter(entry => entry.isFile()).map(entry => entry.name).sort()
    const filename = files.find(name => /^readme\.(md|markdown)$/i.test(name)) ||
        files.find(name => /^readme(\.txt)?$/i.test(name))
    if (!filename) {
        return ''
    }
    const content = await fs.readFile(path.join(packagePath, filename), 'utf8')
    return content.replace(/^\uFEFF/, '').slice(0, MAX_README_LENGTH)
}

function extractTarball (src, dstDir) {
    return tar.extract({
        file: src,
        cwd: dstDir,
        strip: 1,
        // npm does not include links when publishing a module, so any that are
        // present are not legitimate
        filter: (path, entry) => entry.type !== 'SymbolicLink' && entry.type !== 'Link'
    })
}

function getNodeDefinitions (filename) {
    const content = fs.readFileSync(filename, 'utf8')
    // console.error(filename);
    const parts = []

    const dom = new JSDOM(content)
    const scriptNodes = dom.window.document.querySelectorAll('script')
    scriptNodes.forEach(node => {
        const nodeType = node.getAttribute('type') || 'text/javascript'
        if (nodeType === 'text/javascript' || nodeType === 'module') {
            parts.push({
                type: nodeType,
                content: node.textContent
            })
        }
    })
    if (parts.length === 0) {
        throw new Error('No <script> sections found')
    }
    const defs = {}
    const errors = []
    let count = 0
    parts.forEach(function (part) {
        const p = part.content
        const partType = part.type
        const sourceType = partType === 'module' ? 'module' : 'script'
        try {
            const a = acorn.parse(p, { ecmaVersion: 'latest', sourceType })
            // walk.simple(a,{Property(node) { if (node.key.name === 'defaults') console.log(node.value.properties.map(function(n) { return n.key.name})); }})
            walk.simple(a, {
                CallExpression (node) {
                    if (node.callee.property && node.callee.property.name === 'registerType') {
                        const nodeTypeNode = node.arguments[0]
                        const nodeDefNode = node.arguments[1]
                        if (nodeTypeNode.type === 'Literal') {
                            const defType = nodeTypeNode.value
                            if (nodeDefNode.type === 'ObjectExpression') {
                                defs[defType] = {}
                                count++
                                nodeDefNode.properties.forEach(function (nodeDef) {
                                    if (nodeDef.key.name === 'defaults') {
                                        if (!nodeDef.value.properties) {
                                            errors.push({ code: 'defaults-not-inline' })
                                        } else {
                                            defs[defType].defaults = {}
                                            nodeDef.value.properties.forEach(function (n) { defs[defType].defaults[n.key.name] = {} })
                                        }
                                    } else if (nodeDef.key.name === 'credentials') {
                                        if (!nodeDef.value.properties) {
                                            errors.push({ code: 'credentials-not-inline' })
                                        } else {
                                            defs[defType].credentials = nodeDef.value.properties.map(function (n) { return n.key.name })
                                        }
                                    } else if (nodeDef.key.name === 'icon') {
                                        if (nodeDef.value.type === 'Literal') {
                                            defs[defType].icon = nodeDef.value.value
                                        } else {
                                            errors.push({ code: 'icon-not-inline' })
                                        }
                                    } else if (nodeDef.key.name === 'color') {
                                        if (nodeDef.value.type === 'Literal') {
                                            defs[defType].color = nodeDef.value.value
                                        } else {
                                            errors.push({ code: 'color-not-inline' })
                                        }
                                    } else if (nodeDef.key.name === 'inputs') {
                                        if (nodeDef.value.type === 'Literal') {
                                            defs[defType].inputs = nodeDef.value.value
                                        } else {
                                            errors.push({ code: 'inputs-not-inline' })
                                        }
                                    } else if (nodeDef.key.name === 'outputs') {
                                        if (nodeDef.value.type === 'Literal') {
                                            defs[defType].outputs = nodeDef.value.value
                                        } else {
                                            errors.push({ code: 'outputs-not-inline' })
                                        }
                                    }
                                })
                            } else {
                                errors.push({
                                    code: 'non-objectexpression',
                                    message: util.inspect(nodeDefNode)
                                })
                            }
                        } else {
                            errors.push({
                                code: 'non-literal',
                                message: util.inspect(nodeTypeNode)
                            })
                        }
                    }
                }
            })
        } catch (err) {
            console.log(p)

            errors.push({
                code: 'parse',
                message: 'at:' + err.pos + ' ' + p.substr(Math.max(0, err.pos - 10), 20)
            })
            throw err
        }
    })
    if (count === 0) {
        if (errors.length > 0) {
            throw new Error('Syntax errors parsing <script>:\n   ' + errors.map(function (err) { return err.message }).join('\n   '))
        }
        throw new Error('No type definitions found')
    }
    if (errors.length > 0) {
        defs.__errors__ = errors
    }
    return defs
}

async function examineModule (name) {
    const nodePath = path.join(NODE_DIR, name, 'package')

    const packageJSON = fs.readJsonSync(path.join(nodePath, 'package.json'))
    if (!packageJSON['node-red']) {
        return null
    }

    const nodes = packageJSON['node-red'].nodes
    packageJSON['node-red'].nodes = {}

    packageJSON.types = []
    for (const n in nodes) {
        if (Object.prototype.hasOwnProperty.call(nodes, n)) {
            const file = nodes[n]
            const htmlFile = path.join(nodePath, path.dirname(file), path.basename(file, '.js') + '.html')
            let def = {}
            try {
                def = getNodeDefinitions(htmlFile)
            } catch (err) {
                events.add({
                    action: 'error',
                    module: name,
                    version: packageJSON.version,
                    message: 'Script parse error: ' + err.toString()
                })
            }
            packageJSON.types = packageJSON.types.concat(Object.keys(def))

            for (const type in def) {
                if (Object.prototype.hasOwnProperty.call(def, type)) {
                    if (def[type].icon) {
                        const iconPath = path.join(nodePath, path.dirname(file), 'icons', def[type].icon)
                        if (fs.existsSync(iconPath)) {
                            const bucketKey = `nodes/${packageJSON.name}/${type}`
                            def[type].iconUrl = await aws.upload(iconPath, bucketKey)
                        }
                    }
                }
            }
            packageJSON['node-red'].nodes[n] = {
                file,
                types: def
            }
        }
    }
    return packageJSON
}

// function pruneRemoved () {
//     // Remove any nodes that no longer show up on the npm query results
//     return getAllFromNPM().then(fullList => {
//         return new Promise((resolve, reject) => {
//             // Get the list of known nodes so we can spot deleted entries
//             const promises = []
//             const foundNodes = {}
//             fullList.forEach(function (r) {
//                 foundNodes[r.name] = true
//             })
//             npmNodes.get({ _id: 1 }).then(function (knownNodes) {
//                 knownNodes.forEach(function (r) {
//                     if (!foundNodes[r._id]) {
//                         // console.log("Local node not found remotely:",r._id);
//                         promises.push(
//                             npmNodes.remove(r._id).then(() => {
//                                 events.add({
//                                     action: 'remove',
//                                     module: r._id,
//                                     message: 'Module not found on npm'
//                                 })
//                             }).then(() => {
//                                 return { value: r._id }
//                             }).catch(err => {
//                                 return { state: 'rejected', value: err.toString() }
//                             })
//                         )
//                     }
//                 })
//             })
//             resolve(Promise.all(promises))
//         })
//     })
// }

// async function getAllFromNPM () {
//     return new Promise((resolve, reject) => {
//         const options = {
//             host: 'registry.npmjs.org',
//             path: '/-/_view/byKeyword?startkey=["node-red"]&endkey=["node-red",{}]&group_level=3'
//         }
//         request('http://registry.npmjs.org/-/_view/byKeyword?startkey=[%22node-red%22]&endkey=[%22node-red%22,{}]&group_level=3', function (err, resp, body) {
//             if (err) {
//                 events.add({
//                     action: 'error',
//                     message: 'Error retrieving npm feed: ' + err.toString()
//                 })
//                 reject(err)
//             } else {
//                 // console.log("[",body,"]")
//                 try {
//                     const response = JSON.parse(body)
//                     const result = response.rows.map(function (r) {
//                         const row = r.key
//                         return { name: row[1], desc: row[2] }
//                     })
//                     resolve(result)
//                 } catch (err2) {
//                     console.log(err2)
//                     console.log(body)
//                     events.add({
//                         action: 'error',
//                         message: 'Error retrieving npm feed. Bad response: ' + err2.toString()
//                     })
//                     reject(err2)
//                 }
//             }
//         })
//     })
// }

function processUpdated (list) {
    const promises = []
    list.forEach(function (item) {
        console.log('processUpdate', item.name)
        const name = item.name
        let isKnown = false
        console.log(item.name, 'npmNodes.get')
        promises.push(
            npmNodes.get(name, { updated_at: 1, 'dist-tags': 1, rating: 1 }).catch(function (err) {
                const msg = err.toString()
                if (/node not found/.test(msg)) {
                    console.log(item.name, ': not already known')
                } else {
                    console.log(item.name, 'ERROR npmNodes.get', err.toString())
                }
                return null
            }).then(function (prevInfo) {
                let lastUpdateTime = 0
                let knownVersion = null
                if (prevInfo) {
                    isKnown = true
                    lastUpdateTime = (new Date(prevInfo.updated_at)).getTime()
                    knownVersion = prevInfo['dist-tags'] && prevInfo['dist-tags'].latest
                }
                return getLatestVersion(name, knownVersion).then(function (info) {
                    // copy over previous rating
                    if (info && prevInfo && prevInfo.rating) {
                        info.rating = prevInfo.rating
                    }
                    if (info) {
                        console.log(item.name, 'npmNodes.save')
                        return npmNodes.save(info).then(function (saveResponse) {
                            if (info) {
                                events.add({
                                    action: 'update',
                                    module: info.name,
                                    version: info['dist-tags'].latest
                                })
                                try {
                                    if (Date.parse(info.time.modified) - lastUpdateTime > 1000 * 60 * 60 * 2) {
                                        toot(info)
                                    } else {
                                        console.log(name, ': not tooting (' + (Date.parse(info.time.modified) - lastUpdateTime) + ')')
                                    }
                                } catch (err) {
                                    console.log(name, ': error deciding whether to toot:', err.stack)
                                }
                            }
                            return saveResponse
                        })
                    }
                    if (prevInfo) {
                        console.log(item.name, 'already handled this version')
                    } else {
                        console.log(item.name, 'already rejected this version')
                        const err = new Error('already rejected this version')
                        throw err
                    }
                    return null
                }).catch(async function (err) {
                    console.log(item.name, 'ERROR', err.toString())
                    if (!prevInfo || err.doNotRemove) {
                        throw err
                    }
                    try {
                        await removeModule(name)
                    } catch (err2) {
                        console.log('Remove failed', name, err2)
                        throw err2
                    }
                    console.log('Removed', name, err)
                    // This is shown to the user, who would otherwise not know it was removed
                    err.message += '. It has been removed from the library.'
                    throw err
                })
            }).then(function (res) {
                return refreshDownload(item.name).then(dlResult => res)
            }).then(function (res) {
                if (res) {
                    console.log(item.name, 'Generating scorecard')
                    const name = res.split(' ')[0]
                    const version = res.split(' ')[1].replace('(', '').replace(')', '')
                    const nodePath = path.join(NODE_DIR, name, 'package')
                    scorecard.scorecard(name, version, nodePath)
                }
                return res
            }).then(function (res) {
                console.log('processUpdate DONE', item.name)
                return { state: 'fulfilled', value: res ? (isKnown ? 'Updated ' : 'Added ') + res : null }
            }).catch(function (err) {
                return { state: 'rejected', reason: err }
            })
        )
    })
    return Promise.all(promises).then(function (results) {
        return results
    })
}

/**
 * Remove a module from the database, along with everything downloaded for it. If the
 * tarball was left behind, that version would be treated as already handled, so could
 * not be added again.
 */
async function removeModule (name) {
    const nodePath = path.join(NODE_DIR, name)
    // Names such as '@scope/..' are considered valid, but are not the module's own directory
    if (name.split('/').some(part => /^\.*$/.test(part))) {
        throw new Error(`${name}: invalid module name`)
    }
    await npmNodes.remove(name)
    await fs.remove(nodePath)
}

function refreshModule (module) {
    return processUpdated([{ name: module }])
}

function toot (info) {
    if (info) {
        let t = '📦 ' + info.name + ' (' + info['dist-tags'].latest + ')\n\n' + info.description
        if (t.length > 250) {
            t = t.slice(0, 249) + '\u2026'
        }
        t += '\n\nhttps://flows.nodered.org/node/' + info.name
        if (!process.env.NO_TWEET && process.env.FLOW_ENV === 'PRODUCTION') {
            // Do not wait for this to complete
            mastodon.postStatus(t).catch(err => {
                console.log('Mastodon error: ', err.cause?.code || err.message)
            })
        } else {
            console.log('Toot:')
            console.log('-------')
            console.log(t)
            console.log('-------')
        }
    }
}

function timeout (ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
}

async function refreshDownloads (nodes, startCount, totalCount) {
    nodes = nodes || await npmNodes.get({ _id: 1 })
    startCount = startCount || 0
    totalCount = totalCount || nodes.length

    const list = nodes.splice(0, 15)
    const promises = list.map(function (entry) {
        startCount++
        console.log(`${startCount}/${totalCount}`, 'refreshDownload', entry._id)
        return refreshDownload(entry._id)
    })
    await Promise.all(promises)

    if (nodes.length > 0) {
        await timeout(500)
        await refreshDownloads(nodes, startCount, totalCount)
    }
}

async function refreshDownload (module) {
    try {
        const downloads = {
            week: await npm.getDownloadCount(module, 'last-week')
        }
        return npmNodes.update(module, { downloads }).catch(err => {
            console.log('Error refreshing downloads module:', module, ' ERROR:', err.toString())
        })
    } catch (err) {
        console.log('Error refreshing downloads module:', module, ' ERROR:', err.toString())
        return Promise.resolve()
    }
}

function pruneRatings () {
    return ratings.getRatedModules().then(function (ratedModules) {
        const promises = []
        ratedModules.forEach(function (name) {
            promises.push(
                npmNodes.get(name).then(function (node) {
                    return null
                }).catch(function (err) {
                    if (err.message.startsWith('node not found:')) {
                        return ratings.removeForModule(name).then(function () {
                            return events.add({
                                action: 'remove_ratings',
                                module: name,
                                message: 'ratings removed'
                            })
                        }).then(function () {
                            return name + ' ratings removed'
                        })
                    } else {
                        throw err
                    }
                }).then(res => {
                    return { state: 'fulfilled', value: res }
                }).catch(e => {
                    return { state: 'rejected', reason: e }
                })
            )
        })
        return Promise.all(promises).then(function (results) {
            return results.filter(function (res) {
                return res.state === 'rejected' || res.value
            })
        })
    })
}

module.exports = {
    refreshModule,
    removeModule,
    refreshDownloads,
    getLatestVersion,
    pruneRatings,
    getNodeDefinitions,
    getReadme,
    extractTarball
}
