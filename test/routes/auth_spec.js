/* eslint-disable n/no-unpublished-require */
const express = require('express')
const { OAuth2 } = require('oauth')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const github = require('../../lib/github')
const users = require('../../lib/users')
const authRoutes = require('../../routes/auth')

const sandbox = sinon.createSandbox()

describe('auth routes', function () {
    let server
    let baseUrl
    let session

    before(function (done) {
        const app = express()
        app.use((req, res, next) => { req.session = session; next() })
        app.use(authRoutes)
        server = app.listen(0, '127.0.0.1', function () {
            baseUrl = `http://127.0.0.1:${server.address().port}`
            done()
        })
    })

    afterEach(function () {
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    async function getRedirect (path) {
        const response = await fetch(baseUrl + path, { redirect: 'manual' })
        return response.headers.get('location')
    }

    const cases = {
        '/node/node-red-dashboard': '/node/node-red-dashboard',
        '/node/@scope/name': '/node/@scope/name',
        '/search?term=a&type=node#top': '/search?term=a&type=node#top',
        '': '/',
        'https://example.com': '/',
        '//example.com': '/',
        '/\\example.com': '/',
        '/\t/example.com': '/',
        '/.//example.com': '/',
        'javascript:alert(1)': '/',
        'example.com': '/'
    }

    Object.entries(cases).forEach(([returnPath, expected]) => {
        const query = '/login?return=' + encodeURIComponent(returnPath)

        it(`redirects to ${expected} for ${JSON.stringify(returnPath)} if already logged in`, async function () {
            session = { accessToken: 'token' }
            const location = await getRedirect(query)
            location.should.equal(expected)
        })

        it(`redirects to ${expected} for ${JSON.stringify(returnPath)} after logging in`, async function () {
            session = {}
            const authorizeUrl = await getRedirect(query)
            authorizeUrl.should.startWith('https://github.com/login/oauth/authorize')

            sandbox.stub(OAuth2.prototype, 'getOAuthAccessToken').yields(null, 'token')
            sandbox.stub(github, 'getAuthedUser').resolves({ login: 'test' })
            sandbox.stub(users, 'ensureExists').resolves()
            const state = new URL(authorizeUrl).searchParams.get('state')
            const location = await getRedirect('/login/callback?code=abc&state=' + state)
            location.should.equal(expected)
        })
    })

    it('does not log in if the user cannot be retrieved from github', async function () {
        session = { oauthState: 'state' }
        sandbox.stub(OAuth2.prototype, 'getOAuthAccessToken').yields(null, 'token')
        sandbox.stub(github, 'getAuthedUser').rejects(new Error('GitHub request failed: 503'))
        const response = await fetch(baseUrl + '/login/callback?code=abc&state=state')
        response.status.should.equal(400)
        session.should.not.have.property('accessToken')
        session.should.not.have.property('user')
    })

    it('uses a different state for each login', async function () {
        session = {}
        const first = new URL(await getRedirect('/login')).searchParams.get('state')
        const second = new URL(await getRedirect('/login')).searchParams.get('state')
        first.should.match(/^[0-9a-f]{32}$/)
        second.should.not.equal(first)
        session.oauthState.should.equal(second)
    })

    Object.entries({
        'the state is missing': [{ oauthState: 'state' }, ''],
        'the state does not match': [{ oauthState: 'state' }, '&state=other'],
        'the state is repeated': [{ oauthState: 'state' }, '&state=state&state=state'],
        'no login was started': [{}, '&state=state'],
        'no login was started and there is no state': [{}, '']
    }).forEach(([name, [initialSession, query]]) => {
        it(`rejects the callback if ${name}`, async function () {
            session = { ...initialSession }
            const getToken = sandbox.stub(OAuth2.prototype, 'getOAuthAccessToken')
            const response = await fetch(baseUrl + '/login/callback?code=abc' + query)
            response.status.should.equal(403)
            sinon.assert.notCalled(getToken)
            session.should.eql({})
        })
    })

    it('ignores repeated return parameters', async function () {
        session = { accessToken: 'token' }
        const location = await getRedirect('/login?return=/a&return=//example.com')
        location.should.equal('/')
    })
})
