/* eslint-disable n/no-unpublished-require */
const express = require('express')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')
const adminRoutes = require('../../routes/admin')

describe('admin routes', function () {
    let server
    let baseUrl
    let user
    let originalEvents

    before(function (done) {
        originalEvents = db.events
        const cursor = {
            sort: () => cursor,
            limit: () => cursor,
            toArray: async () => [{ ts: 0, action: 'update', module: 'test-module', message: '<b>test</b>' }]
        }
        db.events = { find: sinon.stub().returns(cursor) }
        const app = express()
        app.use((req, res, next) => { req.session = { user }; next() })
        app.use(adminRoutes)
        server = app.listen(0, '127.0.0.1', function () {
            baseUrl = `http://127.0.0.1:${server.address().port}`
            done()
        })
    })

    after(function (done) {
        db.events = originalEvents
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    Object.entries({
        'an anonymous user': undefined,
        'a normal user': { login: 'test' },
        'a moderator': { login: 'test', isModerator: true }
    }).forEach(([name, testUser]) => {
        it(`/admin/log is not available to ${name}`, async function () {
            user = testUser
            const response = await fetch(`${baseUrl}/admin/log`)
            response.status.should.equal(404)
            sinon.assert.notCalled(db.events.find)
        })
    })

    it('/admin/log shows events to an admin', async function () {
        user = { login: 'test', isAdmin: true }
        const response = await fetch(`${baseUrl}/admin/log`)
        response.status.should.equal(200)
        const html = await response.text()
        html.should.containEql('test-module')
        html.should.containEql('1970-01-01T00:00:00.000Z')
        html.should.containEql('&lt;b&gt;test&lt;&#x2F;b&gt;')
    })
})
