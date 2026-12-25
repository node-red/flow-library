/* eslint-disable n/no-unpublished-require */
const express = require('express')
const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')

const sandbox = sinon.createSandbox()

describe('search results', function () {
    let server
    let baseUrl
    let originalFlows
    let things

    before(async function () {
        const app = express()
        app.use((req, res, next) => { req.session = {}; next() })
        app.use(require('../../routes/index'))
        app.use(require('../../routes/api'))
        await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
        baseUrl = `http://127.0.0.1:${server.address().port}`
    })

    beforeEach(function () {
        originalFlows = db.flows
        things = [{ _id: 'abc', type: 'node' }]
        const cursor = { toArray: async () => things }
        cursor.sort = cursor.skip = cursor.limit = () => cursor
        db.flows = { find: sandbox.stub().returns(cursor), countDocuments: async () => 1 }
    })

    afterEach(function () {
        db.flows = originalFlows
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        // fetch keeps connections alive, which would otherwise block the close
        server.closeAllConnections()
    })

    async function getProjection (path) {
        const response = await fetch(baseUrl + path)
        response.status.should.equal(200)
        should(await response.json()).not.have.property('err')
        sinon.assert.calledOnce(db.flows.find)
        return db.flows.find.firstCall.args[1].projection
    }

    ;['/things?format=json', '/things?format=json&view=summary'].forEach(path => {
        it(`${path} returns the full records`, async function () {
            should(await getProjection(path)).be.undefined()
        })
    })

    ;['/things', '/api/v1/search', '/api/v1/search?format=json&allFields=true'].forEach(path => {
        it(`${path} only returns the intended fields`, async function () {
            const projection = await getProjection(path)
            projection.should.have.property('_id')
            projection.should.not.have.property('readme')
        })
    })

    ;['node', 'flow', 'collection'].forEach(type => {
        it(`shows the rating of a ${type} only if it has one`, async function () {
            things = [
                { _id: 'rated', name: 'rated', type, rating: { score: 13 / 3, count: 3 } },
                // Left by removing the only rating
                { _id: 'removed', name: 'removed', type, rating: {} },
                { _id: 'unrated', name: 'unrated', type }
            ]
            const { html } = await (await fetch(baseUrl + '/things')).json()
            html.should.containEql('/removed')
            html.should.not.containEql('NaN')
            html.match(/gistbox-score">[^<]*/g).should.eql(['gistbox-score">4.3'])
        })
    })
})
