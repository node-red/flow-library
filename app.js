const path = require('path')

const bodyParser = require('body-parser')
const { MongoStore } = require('connect-mongo')
const cookieParser = require('cookie-parser')
const express = require('express')
const { rateLimit } = require('express-rate-limit')
const session = require('express-session')
const mustache = require('mustache')
const serveStatic = require('serve-static')

const settings = require('./config')
const db = require('./lib/db')
const templates = require('./lib/templates')

const limiter = rateLimit({
    windowMs: 5 * 60 * 1000, // 5 minutes
    max: 100, // Limit each IP to 100 requests per `window` (here, per 15 minutes)
    standardHeaders: false, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    handler: (req, res, next, options) => {
        console.log(`Rate Limit: ${req.method} ${req.url} ${req.ip} `)
        res.status(options.statusCode).send(options.message)
    }
})

;(async function () {
    await db.init()
    const app = express()

    app.use(cookieParser())
    if (!settings.maintenance) {
        app.use(session({
            store: MongoStore.create({
                mongoUrl: settings.mongo.url,
                touchAfter: 24 * 3600,
                collectionName: settings.session.collection || 'sessions_new'
            }),
            key: settings.session.key,
            secret: settings.session.secret,
            saveUninitialized: false,
            resave: false
        }))
        app.use(bodyParser.json())
        app.use(bodyParser.urlencoded({ extended: true }))
    }

    // The fonts never change, so browsers can keep them rather than check on every page
    app.use('/fonts', serveStatic(path.join(__dirname, 'public/fonts'), { maxAge: '1y', immutable: true }))
    app.use('/', serveStatic(path.join(__dirname, 'public')))
    app.use('/js/flow-renderer', serveStatic(path.join(__dirname, 'node_modules/@flowfuse/flow-renderer')))
    if (process.env.FLOW_ENV !== 'PRODUCTION') {
        app.use('*', function (req, res, next) {
            console.log('>', req.url)
            next()
        })
    }

    app.use(limiter)

    if (!settings.maintenance) {
        app.set('trust proxy', 1)
        app.use(require('./routes/index'))
        app.use(require('./routes/auth'))
        app.use(require('./routes/flows'))
        app.use(require('./routes/nodes'))
        app.use(require('./routes/admin'))
        app.use(require('./routes/users'))
        app.use(require('./routes/api'))
        app.use(require('./routes/collections'))
        app.use(require('./routes/categories'))
        app.use(function (err, req, res, next) {
            console.log(`Error: ${req.method} ${req.url} ${req.ip}`, err)
            if (res.headersSent) {
                return next(err)
            }
            const status = err.status >= 400 && err.status < 500 ? err.status : 500
            res.status(status).send(status === 500 ? 'Internal server error' : 'Invalid request')
        })
        app.use(function (req, res) {
            // We see lots of requests to these paths that we don't want to flood
            // the logs with so we missing more interesting things
            if (!/^\/(js|flow|node|css|font|jquery|images|font-awesome)\/?$/i.test(req.url)) {
                console.log(`404: ${req.method} ${req.url} ${req.ip}`)
            }
            res.status(404).send(mustache.render(templates['404'], { sessionuser: req.session.user }, templates.partials))
        })
    } else {
        app.use(function (req, res) {
            res.send(mustache.render(templates.maintenance, {}, templates.partials))
        })
    }
    app.listen(settings.port || 20982)
    console.log(`Listening on http://localhost:${settings.port || 20982}`)
    if (process.env.FLOW_ENV === 'PRODUCTION') {
        require('./lib/events').add({
            action: 'started',
            message: 'Flow Library app started'
        })
    }
})()
