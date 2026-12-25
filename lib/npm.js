const { Readable } = require('stream')
const { pipeline } = require('stream/promises')

const fs = require('fs-extra')

const REGISTRY_URL = 'https://registry.npmjs.org/'
const DOWNLOADS_URL = 'https://api.npmjs.org/downloads/point/'

const TIMEOUT = 30 * 1000
const DOWNLOAD_TIMEOUT = 2 * 60 * 1000

/**
 * Make a request to npm.
 *
 * If it fails, the error has a statusCode property if a response was received. It
 * also has doNotRemove set, as a failed request says nothing about whether a module
 * is valid, so must not cause it to be removed from the library.
 * @param {String} url
 * @param {Number} timeout the time allowed, in ms, including reading the response
 * @param {Function} readResponse called with the response to get the result
 */
async function send (url, timeout, readResponse) {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(timeout) })
        if (!response.ok) {
            await response.body?.cancel()
            const err = new Error(`status ${response.status}`)
            err.statusCode = response.status
            throw err
        }
        return await readResponse(response)
    } catch (err) {
        // fetch puts the useful details in the cause
        const reason = err.cause?.code || err.cause?.message || err.message
        const error = new Error(`request to npm failed: ${reason}`, { cause: err })
        error.statusCode = err.statusCode
        error.doNotRemove = true
        throw error
    }
}

async function getModuleInfo (name) {
    let info
    try {
        info = await send(REGISTRY_URL + name.replace('/', '%2F'), TIMEOUT, response => response.json())
    } catch (err) {
        if (err.statusCode === 404) {
            // This is a definitive answer, so the module can be removed
            throw new Error(`${name}: not found on npm`)
        }
        throw err
    }
    // npm keeps a record of a module that has been unpublished, rather than return
    // a 404. It has the times of the old versions, but not the versions themselves.
    if (info.time?.unpublished && !info.versions) {
        throw new Error(`${name}: unpublished from npm`)
    }
    return info
}

/**
 * Download a file. If it fails, any partial file is removed.
 */
async function downloadFile (url, filename) {
    try {
        await send(url, DOWNLOAD_TIMEOUT, response => {
            return pipeline(Readable.fromWeb(response.body), fs.createWriteStream(filename))
        })
    } catch (err) {
        await fs.remove(filename)
        throw err
    }
}

async function getDownloadCount (name, period) {
    try {
        const result = await send(`${DOWNLOADS_URL}${period}/${name}`, TIMEOUT, response => response.json())
        return result.downloads || 0
    } catch (err) {
        if (err.statusCode === 404) {
            // npm has no stats for the module, for example if it is new
            return 0
        }
        throw err
    }
}

module.exports = {
    getModuleInfo,
    downloadFile,
    getDownloadCount
}
