const https = require('https')

const settings = require('../config')
const defaultAccessToken = settings.github.accessToken

function send (opts) {
    return new Promise((resolve, reject) => {
        const accessToken = opts.accessToken || defaultAccessToken
        const method = (opts.method || 'GET').toUpperCase()
        const path = opts.path
        const headers = opts.headers || {}
        const body = opts.body

        const _headers = {
            'user-agent': 'node-red',
            accept: 'application/vnd.github.v3',
            authorization: 'token ' + accessToken
        }
        if (body) {
            _headers['content-type'] = 'application/json'
        }
        for (const h in headers) {
            _headers[h] = headers[h]
        }
        const options = {
            host: 'api.github.com',
            port: 443,
            path,
            method,
            headers: _headers
        }
        // console.log("---------------");
        // console.log(options);
        // console.log("---------------");
        const req = https.request(options, function (res) {
            res.setEncoding('utf8')
            let data = ''
            res.on('data', function (chunk) {
                data += chunk
            })
            res.on('end', function () {
                if (/^application\/json/.test(res.headers['content-type'])) {
                    try {
                        data = JSON.parse(data)
                        if (!data) {
                            throw new Error('empty response')
                        }
                    } catch (err) {
                        if (res.statusCode < 200 || res.statusCode > 299) {
                            // The status is what matters, not the body
                            resolve({ statusCode: res.statusCode, headers: res.headers, data: null })
                            return
                        }
                        console.log(`invalid response from github: ${method} ${path} ${res.statusCode}`)
                        reject(err)
                        return
                    }
                    data.etag = res.headers.etag
                    data.rateLimit = {
                        limit: res.headers['x-ratelimit-limit'],
                        remaining: res.headers['x-ratelimit-remaining'],
                        reset: res.headers['x-ratelimit-reset']
                    }
                }
                resolve({ statusCode: res.statusCode, headers: res.headers, data })
            })
            res.on('error', onError)
        })
        function onError (e) {
            console.log('problem with request: ' + e.message)
            reject(e)
        }
        req.on('error', onError)

        if (body) {
            req.write(JSON.stringify(body) + '\n')
        }
        req.end()
    })
}

function createError (statusCode, message) {
    const err = new Error(`GitHub request failed: ${statusCode}${message ? ' ' + message : ''}`)
    err.statusCode = statusCode
    return err
}

/**
 * Send a request, rejecting if the response is not successful. The error has a
 * statusCode property if a response was received.
 */
async function sendAndCheck (opts) {
    const result = await send(opts)
    if (result.statusCode < 200 || result.statusCode > 299) {
        if (result.statusCode !== 304) {
            console.log(`github error response: ${opts.method || 'GET'} ${opts.path} ${result.statusCode}`)
        }
        throw createError(result.statusCode, result.data?.message)
    }
    return result.data
}

/**
 * Get a resource. Returns null if it has not changed since lastEtag.
 */
async function getSimple (path, lastEtag) {
    const headers = {}
    if (lastEtag) {
        headers['If-None-Match'] = lastEtag
    }
    console.log('github.getSimple', path)
    try {
        return await sendAndCheck({ path, headers })
    } catch (err) {
        if (lastEtag && err.statusCode === 304) {
            return null
        }
        throw err
    }
}

function getGistFile (fileUrl) {
    return new Promise((resolve, reject) => {
        function onError (e) {
            console.log('problem with request: ' + e.message)
            reject(e)
        }
        const req = https.get(fileUrl, function (res) {
            res.on('error', onError)
            if (res.statusCode !== 200) {
                res.resume()
                reject(createError(res.statusCode))
                return
            }
            res.setEncoding('utf8')
            let data = ''
            res.on('data', function (chunk) {
                data += chunk
            })
            res.on('end', function () {
                resolve(data)
            })
        })
        req.on('error', onError)
        req.end()
    })
}

module.exports = {
    getGistFile,
    getAuthedUser: function (accessToken) {
        return sendAndCheck({ path: '/user', accessToken })
    },
    getUser: function (user, lastEtag) {
        return getSimple('/users/' + user, lastEtag)
    },

    getGist: function (id, lastEtag) {
        return getSimple('/gists/' + id, lastEtag)
    },

    createGist: function (gistData, accessToken) {
        return sendAndCheck({ path: '/gists', method: 'POST', body: gistData, accessToken })
    }
}
