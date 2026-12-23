const settings = require('../config')

/**
 * Post a public status. Does nothing if Mastodon has not been configured.
 * @param {String} status the text to post
 */
async function postStatus (status) {
    const { url, token } = settings.mastodon || {}
    if (!url || !token) {
        return
    }
    // The configured url is the root of the api, for example https://example.com/api/v1/
    const response = await fetch(url.replace(/\/*$/, '/statuses'), {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: new URLSearchParams({ status, visibility: 'public' }),
        signal: AbortSignal.timeout(60 * 1000)
    })
    if (!response.ok) {
        // The body explains what was wrong with the request
        const details = await response.text()
        throw new Error(`status ${response.status} ${details.substring(0, 200)}`)
    }
    await response.body?.cancel()
}

module.exports = {
    postStatus
}
