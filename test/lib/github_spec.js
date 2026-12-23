/* eslint-disable n/no-unpublished-require */
const { EventEmitter } = require('events')
const https = require('https')
const { PassThrough } = require('stream')

// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')
const gists = require('../../lib/gists')
const github = require('../../lib/github')

const sandbox = sinon.createSandbox()

function stubResponse (body) {
    sandbox.stub(https, 'request').callsFake((options, callback) => {
        const req = new EventEmitter()
        req.write = () => {}
        req.end = () => {
            const res = new PassThrough()
            res.statusCode = 200
            res.headers = { 'content-type': 'application/json; charset=utf-8' }
            callback(res)
            res.end(body)
        }
        return req
    })
}

describe('github', function () {
    let originalFlows

    beforeEach(function () {
        originalFlows = db.flows
    })

    afterEach(function () {
        db.flows = originalFlows
        sandbox.restore()
    })

    it('returns parsed responses', async function () {
        stubResponse('{"login":"test"}')
        const user = await github.getUser('test')
        user.login.should.equal('test')
    })

    it('rejects if the response is not valid JSON', async function () {
        stubResponse('<html>')
        await github.getUser('test').should.be.rejectedWith({ doNotRemove: true })
    })

    it('does not remove a flow if the response is not valid JSON', async function () {
        stubResponse('<html>')
        db.flows = {
            findOne: sandbox.stub().resolves({ _id: 'abc', tags: [] }),
            deleteOne: sandbox.stub().resolves()
        }
        await gists.refresh('abc').should.be.rejected()
        sinon.assert.notCalled(db.flows.deleteOne)
    })
})
