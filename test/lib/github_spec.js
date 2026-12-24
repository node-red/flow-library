/* eslint-disable n/no-unpublished-require */
const { EventEmitter } = require('events')
const https = require('https')
const { PassThrough } = require('stream')

const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')
const gists = require('../../lib/gists')
const github = require('../../lib/github')

const sandbox = sinon.createSandbox()

function stubResponse (body, statusCode = 200) {
    sandbox.stub(https, 'request').callsFake((options, callback) => {
        const req = new EventEmitter()
        req.write = () => {}
        req.end = () => {
            const res = new PassThrough()
            res.statusCode = statusCode
            res.headers = { 'content-type': 'application/json; charset=utf-8' }
            callback(res)
            res.end(body)
        }
        return req
    })
}

describe('github', function () {
    let originalFlows
    let originalTags

    beforeEach(function () {
        originalFlows = db.flows
        originalTags = db.tags
    })

    afterEach(function () {
        db.flows = originalFlows
        db.tags = originalTags
        sandbox.restore()
    })

    it('returns parsed responses', async function () {
        stubResponse('{"login":"test"}')
        const user = await github.getUser('test')
        user.login.should.equal('test')
    })

    it('rejects if the response is not valid JSON', async function () {
        stubResponse('<html>')
        await github.getUser('test').should.be.rejectedWith(SyntaxError)
    })

    ;[401, 403, 404, 429, 500, 503].forEach(statusCode => {
        it(`rejects a ${statusCode} response`, async function () {
            stubResponse('{"message":"test message"}', statusCode)
            const expected = { statusCode, message: `GitHub request failed: ${statusCode} test message` }
            await github.getUser('test').should.be.rejectedWith(expected)
            await github.getAuthedUser('token').should.be.rejectedWith(expected)
            await github.createGist({}, 'token').should.be.rejectedWith(expected)
        })
    })

    it('returns null for a 304 response if an etag was provided', async function () {
        stubResponse('', 304)
        should(await github.getGist('abc', 'etag')).be.null()
    })

    it('rejects if the content of a gist file cannot be retrieved', async function () {
        sandbox.stub(https, 'get').callsFake((url, callback) => {
            const res = new PassThrough()
            res.statusCode = 500
            callback(res)
            res.end('Server Error')
            return Object.assign(new EventEmitter(), { end: () => {} })
        })
        await github.getGistFile('https://example.com').should.be.rejectedWith({ statusCode: 500 })
    })

    describe('refreshing a flow', function () {
        beforeEach(function () {
            db.flows = {
                findOne: sandbox.stub().resolves({ _id: 'abc', etag: 'etag', tags: [] }),
                updateOne: sandbox.stub().resolves(),
                replaceOne: sandbox.stub().resolves(),
                deleteOne: sandbox.stub().resolves()
            }
            db.tags = { deleteMany: sandbox.stub().resolves() }
        })

        it('does not remove the flow if the response is not valid JSON', async function () {
            stubResponse('<html>')
            await gists.refresh('abc').should.be.rejected()
            sinon.assert.notCalled(db.flows.deleteOne)
        })

        ;[401, 403, 429, 500, 503].forEach(statusCode => {
            it(`does not change the flow for a ${statusCode} response`, async function () {
                stubResponse('{"message":"test message"}', statusCode)
                await gists.refresh('abc').should.be.rejectedWith({ statusCode })
                sinon.assert.notCalled(db.flows.deleteOne)
                sinon.assert.notCalled(db.flows.replaceOne)
            })
        })

        it('removes the flow for a 404 response', async function () {
            stubResponse('{"message":"Not Found"}', 404)
            await gists.refresh('abc').should.be.rejectedWith(/removed from the library/)
            sinon.assert.calledWith(db.flows.deleteOne, { _id: 'abc' })
        })

        it('returns null if the gist has not changed', async function () {
            stubResponse('', 304)
            should(await gists.refresh('abc')).be.null()
            sinon.assert.calledOnce(db.flows.updateOne)
            sinon.assert.notCalled(db.flows.deleteOne)
        })
    })
})
