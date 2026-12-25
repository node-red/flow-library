/* eslint-disable n/no-unpublished-require */
const cookieParser = require('cookie-parser')
const express = require('express')
const { JSDOM } = require('jsdom')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const collections = require('../../lib/collections')
const gists = require('../../lib/gists')
const nodes = require('../../lib/nodes')
const ratings = require('../../lib/ratings')

const sandbox = sinon.createSandbox()

const things = {
    node: [nodes, { name: 'abc', versions: { latest: { version: '1.0.0', 'node-red': { nodes: {} } } } }],
    flow: [gists, { description: 'test', readme: '', flow: '[]', owner: { login: 'tester' } }],
    collection: [collections, { name: 'test', description: '', gitOwners: ['tester'], items: [] }]
}

describe('rating on a page', function () {
    let server
    let baseUrl

    before(async function () {
        const app = express()
        app.use(cookieParser())
        app.use((req, res, next) => { req.session = {}; next() })
        app.use(require('../../routes/nodes'))
        app.use(require('../../routes/flows'))
        app.use(require('../../routes/collections'))
        await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
        baseUrl = `http://127.0.0.1:${server.address().port}`
    })

    afterEach(function () {
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        server.closeAllConnections()
    })

    async function getRating (type, rating, cookie) {
        const [lib, thing] = things[type]
        sandbox.stub(ratings, 'getUserRating').resolves(null)
        sandbox.stub(lib, 'get').resolves({ _id: 'abc', ...thing, rating })
        const response = await fetch(`${baseUrl}/${type}/abc`, { headers: { cookie } })
        response.status.should.equal(200)
        const { document } = new JSDOM(await response.text()).window
        const info = [...document.querySelectorAll('.flowinfo')].find(el => el.textContent.startsWith('Rating:'))
        return info.textContent.replace(/\s+/g, ' ')
    }

    for (const type of Object.keys(things)) {
        for (const [visitor, cookie] of [['a new visitor', ''], ['a visitor who has rated something', 'rateID=existing']]) {
            it(`shows the rounded score of a ${type} to ${visitor}`, async function () {
                (await getRating(type, { score: 13 / 3, count: 3 }, cookie)).should.equal('Rating: 4.3 3')
            })

            it(`shows ${visitor} that a ${type} is not rated once its only rating is removed`, async function () {
                (await getRating(type, {}, cookie)).should.equal('Rating: not yet rated')
            })
        }
    }
})
