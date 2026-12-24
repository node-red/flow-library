/* eslint-disable n/no-unpublished-require */
const cookieParser = require('cookie-parser')
const express = require('express')
const { JSDOM } = require('jsdom')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const settings = require('../../config')
const categories = require('../../lib/categories')
const collections = require('../../lib/collections')
const db = require('../../lib/db')
const gists = require('../../lib/gists')
const appUtils = require('../../lib/utils')
const view = require('../../lib/view')

const sandbox = sinon.createSandbox()

const routes = ['index', 'auth', 'flows', 'nodes', 'admin', 'users', 'api', 'collections', 'categories']
    .map(name => require('../../routes/' + name))

// These do not modify anything, and are used by external clients
const EXEMPT = ['POST /api/types']

describe('CSRF protection', function () {
    let server
    let baseUrl
    let originalUsers

    before(async function () {
        const app = express()
        app.use(cookieParser())
        app.use(express.urlencoded({ extended: true }))
        app.use((req, res, next) => {
            req.session = { accessToken: 'token', user: { login: 'test-admin' } }
            next()
        })
        routes.forEach(route => app.use(route))
        app.use((err, req, res, next) => {
            res.status(err.code === 'EBADCSRFTOKEN' ? 403 : 500).send(err.code || err.toString())
        })
        await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
        baseUrl = `http://127.0.0.1:${server.address().port}`
    })

    beforeEach(function () {
        originalUsers = db.users
        db.users = { find: () => ({ toArray: async () => [] }) }
        sandbox.stub(settings, 'admins').value(['test-admin'])
        sandbox.stub(view, 'getTypeCounts').resolves({})
        sandbox.stub(categories, 'getAll').resolves([])
        sandbox.stub(categories, 'get').resolves({ _id: 'cat', name: 'cat', summary: '', description: '' })
        sandbox.stub(categories, 'create').resolves('cat')
        sandbox.stub(collections, 'get').resolves({ _id: 'abc', gitOwners: ['test-admin'] })
        sandbox.stub(collections, 'create').resolves('abc')
        sandbox.stub(collections, 'addItem').resolves('abc')
        sandbox.stub(gists, 'create').resolves('abc')
        sandbox.stub(gists, 'updateTags').resolves()
        sandbox.stub(gists, 'refresh').resolves('abc')
    })

    afterEach(function () {
        db.users = originalUsers
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    it('is applied to every route that modifies something', function () {
        const unprotected = []
        let count = 0
        routes.forEach(app => {
            app._router.stack.filter(layer => layer.route).forEach(({ route }) => {
                Object.keys(route.methods).filter(method => !['get', 'head'].includes(method)).forEach(method => {
                    count++
                    if (!route.stack.some(layer => layer.handle === appUtils.csrfProtection())) {
                        unprotected.push(`${method.toUpperCase()} ${route.path}`)
                    }
                })
            })
        })
        count.should.be.above(20)
        unprotected.should.eql(EXEMPT)
    })

    async function getPage (path) {
        const response = await fetch(baseUrl + path)
        response.status.should.equal(200)
        const html = await response.text()
        const scripts = [...new JSDOM(html).window.document.querySelectorAll('script')].map(e => e.textContent).join('\n')
        return {
            cookie: response.headers.get('set-cookie').split(';')[0],
            toolbarToken: /var csrfToken = "([^"]+)"/.exec(scripts)?.[1],
            formToken: /_csrf(?::| =) '([^']+)'/.exec(scripts)?.[1]
        }
    }

    function post (path, cookie, token) {
        return fetch(baseUrl + path, {
            method: 'POST',
            headers: cookie ? { cookie } : {},
            body: new URLSearchParams(token ? { _csrf: token } : {})
        })
    }

    const requests = {
        '/flow': () => gists.create,
        '/flow/abc/tags': () => gists.updateTags,
        '/flow/abc/refresh': () => gists.refresh,
        '/collection': () => collections.create,
        '/collection/abc/add/node-red-dashboard': () => collections.addItem,
        '/collection/abc/add/@scope/name': () => collections.addItem,
        '/categories': () => categories.create
    }
    Object.entries(requests).forEach(([path, getStub]) => {
        it(`POST ${path} requires a token`, async function () {
            const { cookie, toolbarToken } = await getPage('/')

            const rejected = await post(path, cookie)
            rejected.status.should.equal(403)
            sinon.assert.notCalled(getStub())

            const accepted = await post(path, cookie, toolbarToken)
            accepted.status.should.equal(200)
            sinon.assert.calledOnce(getStub())
        })
    })

    ;['/', '/search', '/user/someone', '/categories/cat'].forEach(path => {
        it(`${path} provides a token for adding to a collection`, async function () {
            const { cookie, toolbarToken } = await getPage(path)
            const response = await post('/collection/abc/add/node-red-dashboard', cookie, toolbarToken)
            response.status.should.equal(200)
        })
    })

    Object.entries({
        '/add/flow': '/flow',
        '/add/collection': '/collection',
        '/add/category': '/categories'
    }).forEach(([page, target]) => {
        it(`${page} includes a token in the request it makes`, async function () {
            const { cookie, formToken } = await getPage(page)
            const response = await post(target, cookie, formToken)
            response.status.should.equal(200)
        })
    })
})
