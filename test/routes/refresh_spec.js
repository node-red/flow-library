/* eslint-disable n/no-unpublished-require */
const path = require('path')

const express = require('express')
const { JSDOM, VirtualConsole } = require('jsdom')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const npmModules = require('../../lib/modules')
const npmNodes = require('../../lib/nodes')
const nodeRoutes = require('../../routes/nodes')

const sandbox = sinon.createSandbox()

describe('check for update', function () {
    // Loading the page and its scripts can be slow in CI
    this.timeout(10000)

    let server
    let baseUrl
    let dom

    before(function (done) {
        const app = express()
        app.use((req, res, next) => {
            req.session = { user: { login: 'tester' } }
            req.cookies = {}
            next()
        })
        app.use(express.urlencoded({ extended: true }))
        app.use(express.static(path.join(__dirname, '../../public')))
        app.use(nodeRoutes)
        server = app.listen(0, '127.0.0.1', function () {
            baseUrl = `http://127.0.0.1:${server.address().port}`
            done()
        })
    })

    afterEach(function () {
        dom?.window.close()
        sandbox.restore()
    })

    after(function (done) {
        server.close(done)
        server.closeAllConnections()
    })

    // Load the page as a browser would, click the button, and return the result it shows
    async function checkForUpdate (name) {
        sandbox.stub(console, 'log')
        sandbox.stub(npmNodes, 'get').resolves({
            _id: name,
            name,
            versions: { latest: { version: '1.0.0', 'node-red': { nodes: {} } } }
        })
        dom = await JSDOM.fromURL(`${baseUrl}/node/${name}`, {
            runScripts: 'dangerously',
            resources: 'usable',
            virtualConsole: new VirtualConsole()
        })
        const { window } = dom
        await new Promise(resolve => window.addEventListener('load', resolve))
        window.document.getElementById('refresh-button').click()
        const message = window.document.getElementById('refresh-node-error')
        while (!message.textContent) {
            await new Promise(resolve => setTimeout(resolve, 10))
        }
        return message.textContent
    }

    for (const name of ['node-red-dashboard', '@flowfuse/node-red-dashboard']) {
        it(`sends the name of ${name}`, async function () {
            const refresh = sandbox.stub(npmModules, 'refreshModule').resolves([{ state: 'fulfilled' }])
            const message = await checkForUpdate(name)
            message.should.equal('Module already at latest version')
            refresh.calledOnceWithExactly(name).should.be.true()
        })
    }
})
