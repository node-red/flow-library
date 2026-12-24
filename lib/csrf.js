const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS']

// These do not modify anything, and may be used by other sites
const EXEMPT_PATHS = ['/api/types']

/**
 * Check whether a request was made by a page on another site.
 *
 * All current browsers set the Sec-Fetch-Site header, and it cannot be modified by
 * a page. It is not sent for insecure urls, other than localhost, or by some older
 * browsers, so fall back to checking the Origin header.
 *
 * If neither are present then the request is not from a browser, so there is no
 * user whose session could be misused.
 */
function isCrossOrigin (req) {
    const site = req.get('sec-fetch-site')
    if (site) {
        // 'none' is a request made by the user directly, rather than by a page
        return site !== 'same-origin' && site !== 'none'
    }
    const origin = req.get('origin')
    if (!origin) {
        return false
    }
    try {
        return new URL(origin).host !== req.get('host')
    } catch (err) {
        // The origin can be 'null', for example from a sandboxed iframe
        return true
    }
}

/**
 * Middleware that protects against cross-site request forgery, by rejecting any
 * request that could modify something if it was made by another site
 */
function rejectCrossOrigin (req, res, next) {
    if (SAFE_METHODS.includes(req.method) || EXEMPT_PATHS.includes(req.path) || !isCrossOrigin(req)) {
        next()
        return
    }
    console.log(`CSRF Error: ${req.method} ${req.url} ${req.ip} site:${req.get('sec-fetch-site')} origin:${req.get('origin')}`)
    res.status(403).send('Invalid request')
}

module.exports = {
    rejectCrossOrigin
}
