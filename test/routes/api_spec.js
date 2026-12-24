/* eslint-disable n/no-unpublished-require */
const express = require('express')
const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')
const appUtils = require('../../lib/utils')
const apiRoutes = require('../../routes/api')

const sandbox = sinon.createSandbox()

describe('api routes', function () {
    let server
    let baseUrl
    let originalFlows
    let handledError

    before(function (done) {
        originalFlows = db.flows
        const app = express()
        app.use(express.json())
        app.use(apiRoutes)
        app.get('/reject', appUtils.asyncHandler(async function () {
            throw new Error('rejected')
        }))
        app.use(function (err, req, res, next) {
            handledError = err
            res.status(500).end()
        })
        server = app.listen(0, '127.0.0.1', function () {
            baseUrl = `http://127.0.0.1:${server.address().port}`
            done()
        })
    })

    beforeEach(function () {
        handledError = null
        db.flows = { find: sandbox.stub() }
    })

    afterEach(function () {
        sandbox.restore()
    })

    after(function (done) {
        db.flows = originalFlows
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    it('GET /api/v1/search returns 404 for an unknown collection', async function () {
        db.flows.find.returns({ toArray: async () => [] })
        const response = await fetch(`${baseUrl}/api/v1/search?collection=unknown`)
        response.status.should.equal(404)
        should(handledError).be.null()
    })

    Object.entries({
        full: ['', ['_id', 'description', 'keywords'], ['readme', 'versions', 'flow', 'scorecard']],
        summary: ['?view=summary', ['_id', 'summary'], ['description', 'readme', 'versions', 'flow', 'scorecard']]
    }).forEach(([name, [query, included, excluded]]) => {
        it(`GET /api/v1/search only asks for the fields in the ${name} view`, async function () {
            const cursor = { toArray: async () => [{ _id: 'abc' }] }
            cursor.sort = cursor.skip = cursor.limit = () => cursor
            db.flows.find.returns(cursor)
            db.flows.countDocuments = async () => 1
            const response = await fetch(`${baseUrl}/api/v1/search${query}`)
            should(await response.json()).eql({ count: 1, things: [{ _id: 'abc' }] })

            // The driver silently ignores the fields if they are not under 'projection'
            const options = db.flows.find.firstCall.args[1]
            Object.keys(options).should.eql(['projection'])
            options.projection.should.have.properties(included)
            options.projection.should.not.have.any.properties(excluded)
        })
    })

    it('GET /api/v1/search passes database errors to the error handler', async function () {
        db.flows.find.returns({ toArray: async () => { throw new Error('db error') } })
        const response = await fetch(`${baseUrl}/api/v1/search?collection=any`)
        response.status.should.equal(500)
        handledError.message.should.equal('db error')
    })

    it('POST /api/types returns 400 if types is not an array', async function () {
        const response = await fetch(`${baseUrl}/api/types`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ types: 'inject' })
        })
        response.status.should.equal(400)
        should(handledError).be.null()
    })

    it('asyncHandler passes rejections to the error handler', async function () {
        const response = await fetch(`${baseUrl}/reject`)
        response.status.should.equal(500)
        handledError.message.should.equal('rejected')
    })
})
