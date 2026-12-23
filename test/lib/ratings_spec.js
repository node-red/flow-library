/* eslint-disable n/no-unpublished-require */
const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')
const events = require('../../lib/events')
const nodes = require('../../lib/nodes')
const ratings = require('../../lib/ratings')

const sandbox = sinon.createSandbox()

describe('ratings', function () {
    const query = { module: 'node-red-dashboard', user: 'testuser' }
    let originalRatings

    beforeEach(function () {
        // The collections only exist once db.init has connected to a database
        originalRatings = db.ratings
        db.ratings = {
            updateOne: sandbox.stub().resolves(),
            deleteOne: sandbox.stub().resolves(),
            findOne: sandbox.stub().resolves(null),
            distinct: sandbox.stub().resolves([]),
            aggregate: sandbox.stub()
        }
        sandbox.stub(events, 'add').resolves()
        sandbox.stub(nodes, 'update').resolves()
        setTotals([])
    })

    afterEach(function () {
        db.ratings = originalRatings
        sandbox.restore()
    })

    function setTotals (totals) {
        db.ratings.aggregate.returns({ toArray: async () => totals })
    }

    it('#rateThing saves a rating and updates the score', async function () {
        setTotals([{ _id: 'node-red-dashboard', total: 9, count: 2 }])
        await ratings.rateThing('node-red-dashboard', 'testuser', '4')
        sinon.assert.calledOnceWithExactly(db.ratings.updateOne,
            query,
            { $set: { ...query, rating: 4, time: sinon.match.date } },
            { upsert: true }
        )
        sinon.assert.notCalled(db.ratings.deleteOne)
        sinon.assert.calledOnceWithExactly(nodes.update, 'node-red-dashboard', { rating: { score: 4.5, count: 2 } })
    })

    it('#rateThing removes a rating of 0', async function () {
        await ratings.rateThing('node-red-dashboard', 'testuser', 0)
        sinon.assert.calledOnceWithExactly(db.ratings.deleteOne, query)
        sinon.assert.notCalled(db.ratings.updateOne)
        sinon.assert.calledOnceWithExactly(nodes.update, 'node-red-dashboard', { rating: {} })
    })

    it('#get', async function () {
        const userRating = { ...query, rating: 4 }
        setTotals([{ _id: 'node-red-dashboard', total: 19, count: 2 }])
        db.ratings.findOne.withArgs(query).resolves(userRating)
        const found = await ratings.get('node-red-dashboard', 'testuser')
        found.should.eql({ module: 'node-red-dashboard', total: 19, count: 2, userRating })
    })

    it('#get no user rating', async function () {
        setTotals([{ _id: 'node-red-dashboard', total: 19, count: 2 }])
        const found = await ratings.get('node-red-dashboard', 'testuser')
        found.should.eql({ module: 'node-red-dashboard', total: 19, count: 2 })
    })

    it('#get not rated', async function () {
        should(await ratings.get('node-red-dashboard', 'testuser')).be.null()
    })

    it('#getRatedModules', async function () {
        const list = ['node-red-dashboard', 'node-red-contrib-influxdb', 'node-red-contrib-noble']
        db.ratings.distinct.withArgs('module').resolves(list)
        const found = await ratings.getRatedModules()
        found.should.eql(list)
    })

    it('#removeForModule', async function () {
        await ratings.removeForModule('node-red-dashboard')
        sinon.assert.calledOnceWithExactly(db.ratings.deleteOne, { module: 'node-red-dashboard' })
    })
})
