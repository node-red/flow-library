const createDOMPurify = require('dompurify')
const { JSDOM } = require('jsdom')
const window = new JSDOM('').window
const DOMPurify = createDOMPurify(window)
const { marked } = require('marked')

function formatDate (dateString) {
    if (!dateString) {
        return ''
    }
    const now = Date.now()
    const d = new Date(dateString)
    let delta = now - d.getTime()

    delta /= 1000

    if (delta < 60) {
        return 'seconds ago'
    }

    delta = Math.floor(delta / 60)

    if (delta < 10) {
        return 'minutes ago'
    }
    if (delta < 60) {
        return delta + ' minutes ago'
    }

    delta = Math.floor(delta / 60)

    if (delta < 24) {
        return delta + ' hour' + (delta > 1 ? 's' : '') + ' ago'
    }

    delta = Math.floor(delta / 24)

    if (delta < 7) {
        return delta + ' day' + (delta > 1 ? 's' : '') + ' ago'
    }
    let weeks = Math.floor(delta / 7)
    const days = delta % 7

    if (weeks < 4) {
        if (days === 0) {
            return weeks + ' week' + (weeks > 1 ? 's' : '') + ' ago'
        } else {
            return weeks + ' week' + (weeks > 1 ? 's' : '') + ', ' + days + ' day' + (days > 1 ? 's' : '') + ' ago'
        }
    }

    let months = Math.floor(weeks / 4)
    weeks = weeks % 4

    if (months < 12) {
        if (weeks === 0) {
            return months + ' month' + (months > 1 ? 's' : '') + ' ago'
        } else {
            return months + ' month' + (months > 1 ? 's' : '') + ', ' + weeks + ' week' + (weeks > 1 ? 's' : '') + ' ago'
        }
    }

    const years = Math.floor(months / 12)
    months = months % 12

    if (months === 0) {
        return years + ' year' + (years > 1 ? 's' : '') + ' ago'
    } else {
        return years + ' year' + (years > 1 ? 's' : '') + ', ' + months + ' month' + (months > 1 ? 's' : '') + ' ago'
    }
}

function formatShortDate (d) {
    let delta = Date.now() - (new Date(d)).getTime()
    delta /= 1000
    const days = Math.floor(delta / (60 * 60 * 24))
    const weeks = Math.floor(days / 7)
    let months = Math.floor(weeks / 4)
    const years = Math.floor(months / 12)
    if (days < 7) {
        return days + 'd'
    } else if (weeks < 4) {
        return weeks + 'w'
    } else if (months < 12) {
        return months + 'm'
    } else {
        months = months % 12
        if (months > 0) {
            return years + 'y ' + months + 'm'
        }
        return years + 'y'
    }
}

async function renderMarkdown (src, opt) {
    const content = await marked.parse(src, { async: true, ...opt })
    return sanitizeHTML(content)
}

function sanitizeHTML (html) {
    return DOMPurify.sanitize(html)
}

/**
 * Wraps an async route handler so that a rejection is passed to the Express
 * error handler. Express 4 does not do this itself, and an unhandled rejection
 * terminates the process. This can be removed when moving to Express 5.
 * @param {Function} handler the route handler to wrap
 */
function asyncHandler (handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res, next)
        } catch (err) {
            next(err || new Error('Unknown error'))
        }
    }
}

/**
 * Get a safe path to redirect to from a user-provided value. Anything that would
 * leave this site returns '/'.
 * @param {String} returnPath the requested path
 */
function getLocalPath (returnPath) {
    if (typeof returnPath !== 'string' || returnPath[0] !== '/') {
        return '/'
    }
    try {
        // Parse as a browser would, so variants such as '/\\example.com' are caught
        const base = 'http://localhost'
        const url = new URL(returnPath, base)
        const result = url.pathname + url.search + url.hash
        // The normalised path can itself start with '//', for example '/.//example.com'
        if (url.origin === base && !result.startsWith('//')) {
            return result
        }
    } catch (err) {
        // Not a valid url
    }
    return '/'
}

/**
 * Middleware that validates the user has a given role
 * @param {String} role one of user/mod/admin
 */
function requireRole (role) {
    return (req, res, next) => {
        if (req.session.user) {
            if (!role || role === 'user') {
                // Logged in user
                next()
                return
            }
            if (role === 'admin' && req.session.user.isAdmin) {
                next()
                return
            }
            if (role === 'mod' && (req.session.user.isAdmin || req.session.user.isModerator)) {
                next()
                return
            }
        }
        console.log('rejecting request', role, req.session.user)
        res.status(404).send()
    }
}

function generateSummary (desc) {
    let summary = (desc || '').split('\n')[0]
    const re = /\[(.*?)\]\(.*?\)/g
    let m
    while ((m = re.exec(summary)) !== null) {
        summary = summary.substring(0, m.index) + m[1] + summary.substring(m.index + m[0].length)
    }

    if (summary.length > 150) {
        summary = summary.substring(0, 150).split('\n')[0] + '...'
    }
    return summary
}

// Pick a readable label colour for a palette preview from the node's background colour.
// Returns '#ffffff' when white text reads better than the default dark text (#333),
// or null to keep the default. Unknown colour formats also keep the default.
function labelColorForBackground (color) {
    const rgb = parseCssColor(color)
    if (!rgb) {
        return null
    }
    const background = relativeLuminance(rgb)
    const darkText = relativeLuminance([0x33, 0x33, 0x33])
    const whiteContrast = 1.05 / (background + 0.05)
    const darkContrast = (background + 0.05) / (darkText + 0.05)
    return whiteContrast > darkContrast ? '#ffffff' : null
}

function parseCssColor (color) {
    if (typeof color !== 'string') {
        return null
    }
    const value = color.trim().toLowerCase()
    let m = /^#([0-9a-f]{3})$/.exec(value)
    if (m) {
        return m[1].split('').map(ch => parseInt(ch + ch, 16))
    }
    m = /^#([0-9a-f]{6})$/.exec(value)
    if (m) {
        return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16))
    }
    m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(value)
    if (m) {
        return [m[1], m[2], m[3]].map(Number)
    }
    return null
}

function relativeLuminance ([r, g, b]) {
    const [lr, lg, lb] = [r, g, b].map(v => {
        const c = v / 255
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
    })
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

module.exports = {
    asyncHandler,
    generateSummary,
    getLocalPath,
    renderMarkdown,
    sanitizeHTML,
    formatDate,
    formatShortDate,
    requireRole,
    labelColorForBackground
}
