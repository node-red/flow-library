/* eslint-disable n/no-unpublished-require */
const { EventEmitter } = require('events')
const https = require('https')
const { PassThrough } = require('stream')

const cookieParser = require('cookie-parser')
const express = require('express')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const users = require('../../lib/users')
const appUtils = require('../../lib/utils')
const userRoutes = require('../../routes/users')

const sandbox = sinon.createSandbox()

describe('npm verification', function () {
    let server
    let baseUrl
    let headers

    before(async function () {
        const app = express()
        app.use(cookieParser())
        app.use(express.urlencoded({ extended: true }))
        app.use((req, res, next) => {
            req.session = { accessToken: 'token', user: { login: 'github-user' } }
            next()
        })
        app.get('/csrf', appUtils.csrfProtection(), (req, res) => res.send(req.csrfToken()))
        app.use(userRoutes)
        await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
        baseUrl = `http://127.0.0.1:${server.address().port}`
        const response = await fetch(`${baseUrl}/csrf`)
        headers = {
            cookie: response.headers.get('set-cookie').split(';')[0],
            'csrf-token': await response.text()
        }
    })

    beforeEach(function () {
        sandbox.stub(users, 'get').resolves({ _id: 'github-user' })
        sandbox.stub(users, 'update').resolves()
    })

    afterEach(function () {
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    async function verify (statusCode, body) {
        sandbox.stub(https, 'request').callsFake((options, callback) => {
            options.path.should.equal('/-/whoami')
            options.headers.Authorization.should.equal('Bearer npm-token')
            const req = new EventEmitter()
            req.end = () => {
                const res = new PassThrough()
                res.statusCode = statusCode
                res.headers = { 'content-type': 'application/json' }
                callback(res)
                res.end(body)
            }
            return req
        })
        const response = await fetch(`${baseUrl}/settings/npm-verify`, {
            method: 'POST',
            redirect: 'manual',
            headers,
            body: new URLSearchParams({ token: 'npm-token' })
        })
        return response.headers.get('location')
    }

    it('stores the npm username', async function () {
        const location = await verify(200, '{"username":"npm-user"}')
        location.should.equal('/settings#npm-verify=success')
        sinon.assert.calledWith(users.update, { _id: 'github-user', npm_verified: true, npm_login: 'npm-user' })
    })

    const failures = {
        'an unauthorized response': [401, '{"error":"Unauthorized"}'],
        'a response without a username': [200, '{}'],
        'a response that is not valid JSON': [200, '<html>']
    }
    Object.entries(failures).forEach(([name, [statusCode, body]]) => {
        it(`does not update the user for ${name}`, async function () {
            const location = await verify(statusCode, body)
            location.should.equal('/settings#npm-verify=fail')
            sinon.assert.notCalled(users.update)
        })
    })
})
