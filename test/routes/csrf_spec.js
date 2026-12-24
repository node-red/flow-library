/* eslint-disable n/no-unpublished-require */
const http = require('http')

const express = require('express')
const should = require('should')
const sinon = require('sinon')

const { rejectCrossOrigin } = require('../../lib/csrf')

const sandbox = sinon.createSandbox()

// In the order they are added by app.js
const routes = ['index', 'auth', 'flows', 'nodes', 'admin', 'users', 'api', 'collections', 'categories']
    .map(name => require('../../routes/' + name))

// These do not modify anything, and are used by external clients
const EXEMPT = ['POST /api/types']

describe('CSRF protection', function () {
    beforeEach(function () {
        sandbox.stub(console, 'log')
    })

    afterEach(function () {
        sandbox.restore()
    })

    describe('rejectCrossOrigin', function () {
        function isAllowed (headers, method = 'POST', path = '/flow') {
            headers = { host: 'flows.example.com', ...headers }
            const res = { status: sinon.stub().returnsThis(), send: sinon.stub() }
            const next = sinon.stub()
            rejectCrossOrigin({ method, path, url: path, get: name => headers[name] }, res, next)
            if (next.called) {
                sinon.assert.notCalled(res.send)
                return true
            }
            sinon.assert.calledOnceWithExactly(res.status, 403)
            sinon.assert.calledOnce(res.send)
            return false
        }

        const tests = [
            ['a page on this site', { 'sec-fetch-site': 'same-origin' }, true],
            ['the user directly', { 'sec-fetch-site': 'none' }, true],
            ['another site', { 'sec-fetch-site': 'cross-site' }, false],
            ['another subdomain', { 'sec-fetch-site': 'same-site' }, false],
            ['another site, whatever the origin', { 'sec-fetch-site': 'cross-site', origin: 'https://flows.example.com' }, false],
            ['an older browser on this site', { origin: 'https://flows.example.com' }, true],
            ['an older browser on another site', { origin: 'https://example.org' }, false],
            ['an older browser on another subdomain', { origin: 'https://other.example.com' }, false],
            ['an older browser on another port', { origin: 'https://flows.example.com:8443' }, false],
            ['an older browser with a hidden origin', { origin: 'null' }, false],
            ['something that is not a browser', {}, true]
        ]
        tests.forEach(([name, headers, allowed]) => {
            it(`${allowed ? 'allows' : 'rejects'} a request from ${name}`, function () {
                isAllowed(headers).should.equal(allowed)
            })
        })

        it('allows links from other sites', function () {
            isAllowed({ 'sec-fetch-site': 'cross-site' }, 'GET').should.be.true()
            isAllowed({ 'sec-fetch-site': 'cross-site' }, 'HEAD').should.be.true()
        })

        it('rejects every other method', function () {
            ['POST', 'PUT', 'DELETE', 'PATCH'].forEach(method => {
                isAllowed({ 'sec-fetch-site': 'cross-site' }, method).should.be.false()
            })
        })
    })

    describe('routes', function () {
        let server
        let reached

        before(async function () {
            const app = express()
            // Only requests that are not rejected get as far as using the session
            app.use((req, res, next) => {
                Object.defineProperty(req, 'session', {
                    get () {
                        reached = true
                        throw new Error('reached the route')
                    }
                })
                next()
            })
            routes.forEach(route => app.use(route))
            app.use((err, req, res, next) => res.status(500).send(err.toString()))
            await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
        })

        beforeEach(function () {
            reached = false
        })

        after(function (done) {
            server.close(done)
            server.closeAllConnections()
        })

        // fetch does not allow the Sec-Fetch-Site header to be relied on, so use http directly
        function request (method, path, site) {
            return new Promise((resolve, reject) => {
                http.request({
                    host: '127.0.0.1',
                    port: server.address().port,
                    method,
                    path,
                    agent: false,
                    headers: { 'sec-fetch-site': site }
                }, res => {
                    res.resume()
                    res.on('end', () => resolve(res.statusCode))
                }).on('error', reject).end()
            })
        }

        const modifying = routes.flatMap(app => app._router.stack.filter(layer => layer.route).flatMap(({ route }) =>
            Object.keys(route.methods).filter(method => !['get', 'head'].includes(method))
                .map(method => [method.toUpperCase(), route.path])
        ))

        it('finds the routes that modify something', function () {
            modifying.length.should.be.above(20)
            modifying.map(route => route.join(' ')).should.containDeep(['POST /flow', 'PUT /collection/:id', ...EXEMPT])
        })

        modifying.filter(route => !EXEMPT.includes(route.join(' '))).forEach(([method, route]) => {
            it(`${method} ${route} rejects requests from other sites`, async function () {
                const path = route.replace(/:\w+(\([^)]*\))?/g, 'abc')
                should(await request(method, path, 'cross-site')).equal(403)
                reached.should.be.false()
                // Check the same request does get through from this site
                should(await request(method, path, 'same-origin')).not.equal(403)
                reached.should.be.true()
            })
        })

        it('POST /api/types can be used by other sites', async function () {
            should(await request('POST', '/api/types', 'cross-site')).not.equal(403)
        })
    })
})
