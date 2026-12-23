/* eslint-disable n/no-unpublished-require */
const cookieParser = require('cookie-parser')
const express = require('express')
const should = require('should')
const sinon = require('sinon')

const ratings = require('../../lib/ratings')
const appUtils = require('../../lib/utils')

const sandbox = sinon.createSandbox()

const CONSENT = 'cc_cookie=' + encodeURIComponent('{"level":["functionality"]}')

describe('rating routes', function () {
    let server
    let baseUrl
    let csrfCookie
    let csrfToken

    before(async function () {
        const app = express()
        app.use(cookieParser())
        app.use(express.urlencoded({ extended: true }))
        app.use((req, res, next) => { req.session = {}; next() })
        app.get('/csrf', appUtils.csrfProtection(), (req, res) => res.send(req.csrfToken()))
        app.use(require('../../routes/flows'))
        app.use(require('../../routes/nodes'))
        app.use(require('../../routes/collections'))
        await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
        baseUrl = `http://127.0.0.1:${server.address().port}`
        const response = await fetch(`${baseUrl}/csrf`)
        csrfCookie = response.headers.get('set-cookie').split(';')[0]
        csrfToken = await response.text()
    })

    beforeEach(function () {
        sandbox.stub(ratings, 'rateThing').resolves()
    })

    afterEach(function () {
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    function rate (path, cookies) {
        return fetch(`${baseUrl}${path}/rate`, {
            method: 'POST',
            redirect: 'manual',
            headers: { cookie: [csrfCookie, ...cookies].join('; ') },
            body: new URLSearchParams({ _csrf: csrfToken, rating: 4 })
        })
    }

    Object.entries({
        '/flow/abc': 'abc',
        '/node/@scope/name': '@scope/name',
        '/collection/abc': 'abc'
    }).forEach(([path, id]) => {
        it(`${path} creates a unique id for a new user`, async function () {
            const rateIDs = []
            for (let i = 0; i < 2; i++) {
                const response = await rate(path, [CONSENT])
                response.status.should.equal(303)
                response.headers.get('location').should.equal(path)
                const rateID = /rateID=([^;]+)/.exec(response.headers.get('set-cookie'))[1]
                rateID.should.match(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
                sinon.assert.calledWithExactly(ratings.rateThing, id, rateID, 4)
                rateIDs.push(rateID)
            }
            rateIDs[0].should.not.equal(rateIDs[1])
        })

        it(`${path} uses the existing id`, async function () {
            const response = await rate(path, [CONSENT, 'rateID=existing'])
            should(response.headers.get('set-cookie')).be.null()
            sinon.assert.calledOnceWithExactly(ratings.rateThing, id, 'existing', 4)
        })

        it(`${path} does not save a rating without consent`, async function () {
            const response = await rate(path, [])
            response.status.should.equal(303)
            sinon.assert.notCalled(ratings.rateThing)
        })
    })
})
