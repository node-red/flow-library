/* eslint-disable n/no-unpublished-require */
const fs = require('fs')
const path = require('path')

const express = require('express')
const { JSDOM } = require('jsdom')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const gister = require('../../lib/gists')
const flowRoutes = require('../../routes/flows')

const sandbox = sinon.createSandbox()

describe('flow viewer', function () {
    let server
    let baseUrl

    before(function (done) {
        const app = express()
        app.use((req, res, next) => { req.session = {}; next() })
        app.use(flowRoutes)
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
        server.closeAllConnections()
    })

    async function getSharePage (flow, query = '') {
        sandbox.stub(gister, 'get').resolves({
            _id: 'd65deb62ffa0032bec66d7f80eb97b75',
            description: 'test flow',
            owner: { login: 'tester' },
            flow: JSON.stringify(flow)
        })
        const response = await fetch(`${baseUrl}/flow/d65deb62ffa0032bec66d7f80eb97b75/share${query}`)
        response.status.should.equal(200)
        return new JSDOM(await response.text()).window.document
    }

    it('embeds a flow containing HTML without letting it end the script', async function () {
        const name = '</script><img src=x onerror=alert(1)>"\\'
        const document = await getSharePage([{ id: 'a', type: 'inject', z: 'b', name, x: 1, y: 1, wires: [] }])
        document.querySelectorAll('img').length.should.equal(0)
        const scripts = document.querySelectorAll('script[type="module"]')
        scripts.length.should.equal(1)
        scripts[0].textContent.should.containEql('renderFlows')
        scripts[0].textContent.should.not.containEql('<img')
    })

    it('only accepts a number as the height of a shared flow', async function () {
        const style = document => [...document.querySelectorAll('style')].map(el => el.textContent).join('')
        style(await getSharePage([], '?height=600')).should.containEql('calc(600px - 30px)')
        sandbox.restore()
        style(await getSharePage([], '?height=1px}body{display:none')).should.not.containEql('display:none')
        sandbox.restore()
        style(await getSharePage([])).should.containEql('calc(450px - 30px)')
    })

    it('loads a file that the renderer package provides', async function () {
        const document = await getSharePage([])
        const file = /from '\/js\/flow-renderer\/([^?']+)/.exec(document.querySelector('script[type="module"]').textContent)[1]
        fs.existsSync(path.join(__dirname, '../../node_modules/@flowfuse/flow-renderer', file)).should.be.true()
    })
})
