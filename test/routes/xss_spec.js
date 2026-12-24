/* eslint-disable n/no-unpublished-require */
const cookieParser = require('cookie-parser')
const express = require('express')
const { JSDOM } = require('jsdom')
const mustache = require('mustache')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const nodes = require('../../lib/nodes')
const templates = require('../../lib/templates')
const nodeRoutes = require('../../routes/nodes')

const sandbox = sinon.createSandbox()

describe('escaping of user-provided content', function () {
    let server
    let baseUrl

    before(function (done) {
        const app = express()
        app.use(cookieParser())
        app.use((req, res, next) => { req.session = {}; next() })
        app.use(nodeRoutes)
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

    async function getNodePage (readme, repositoryUrl) {
        sandbox.stub(nodes, 'get').resolves({
            _id: 'test-node',
            name: 'test-node',
            readme,
            repository: { url: repositoryUrl },
            versions: { latest: { version: '1.0.0', 'node-red': { nodes: {} } } }
        })
        const response = await fetch(`${baseUrl}/node/test-node`)
        response.status.should.equal(200)
        return new JSDOM(await response.text()).window.document
    }

    it('escapes the collection name', function () {
        const html = mustache.render(templates.partials._collectionNavBox, {
            collection: 'abc',
            collectionName: '<img src=x onerror=alert(1)>'
        })
        html.should.not.containEql('<img')
        html.should.containEql('&lt;img')
    })

    it('does not allow a repository url to add attributes to the readme', async function () {
        const doc = await getNodePage('<img src="a.png">\n\n[link](b.png)', 'https://github.com/a" onerror="alert(1)" onclick="alert(1)')
        doc.querySelectorAll('[onerror]').length.should.equal(0)
        doc.querySelectorAll('a[href*="raw.githubusercontent.com"][onclick]').length.should.equal(0)
    })

    it('still rewrites relative urls in the readme', async function () {
        const doc = await getNodePage('<img src="a.png">\n\n[link](b.md)', 'https://github.com/a/b.git')
        doc.querySelectorAll('img[src="https://raw.githubusercontent.com/a/b/master/a.png"]').length.should.equal(1)
        doc.querySelectorAll('a[href="https://github.com/a/b/blob/master//b.md"]').length.should.equal(1)
    })
})
