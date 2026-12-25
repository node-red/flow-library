/* eslint-disable n/no-unpublished-require */
const http = require('http')
const os = require('os')
const path = require('path')

const fs = require('fs-extra')
const should = require('should')
const sinon = require('sinon')

const db = require('../../lib/db')
const events = require('../../lib/events')
const modules = require('../../lib/modules')
const nodes = require('../../lib/nodes')
const npm = require('../../lib/npm')

const sandbox = sinon.createSandbox()

describe('npm', function () {
    afterEach(function () {
        sandbox.restore()
    })

    function stubFetch (status, body) {
        return sandbox.stub(global, 'fetch').callsFake(async () => new Response(body, { status }))
    }

    describe('#getModuleInfo', function () {
        it('returns the module info', async function () {
            const fetch = stubFetch(200, '{"name":"@scope/test"}')
            const info = await npm.getModuleInfo('@scope/test')
            info.should.eql({ name: '@scope/test' })
            fetch.firstCall.args[0].should.equal('https://registry.npmjs.org/@scope%2Ftest')
        })

        it('allows a module to be removed if it is not on npm', async function () {
            stubFetch(404, '{"error":"Not found"}')
            const err = await npm.getModuleInfo('test').should.be.rejectedWith('test: not found on npm')
            should(err.doNotRemove).be.undefined()
        })

        it('allows a module to be removed if it has been unpublished', async function () {
            // npm returns this with a status of 200
            stubFetch(200, '{"name":"test","time":{"1.0.0":"2026-01-01T00:00:00.000Z","unpublished":{"time":"2026-01-02T00:00:00.000Z","versions":["1.0.0"]}}}')
            const err = await npm.getModuleInfo('test').should.be.rejectedWith('test: unpublished from npm')
            should(err.doNotRemove).be.undefined()
        })

        it('does not allow a module to be removed for other errors', async function () {
            const fetch = stubFetch(503, '{}')
            await npm.getModuleInfo('test').should.be.rejectedWith({ statusCode: 503, doNotRemove: true })
            fetch.restore()
            stubFetch(200, '<html>')
            await npm.getModuleInfo('test').should.be.rejectedWith({ doNotRemove: true })
            global.fetch.restore()
            sandbox.stub(global, 'fetch').rejects(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }))
            await npm.getModuleInfo('test').should.be.rejectedWith({ message: 'request to npm failed: ECONNREFUSED', doNotRemove: true })
        })
    })

    describe('#getDownloadCount', function () {
        it('returns the count', async function () {
            stubFetch(200, '{"downloads":12}')
            const count = await npm.getDownloadCount('test', 'last-week')
            count.should.equal(12)
        })

        it('returns 0 if npm has no stats for the module', async function () {
            stubFetch(404, '{"error":"not found"}')
            const count = await npm.getDownloadCount('test', 'last-week')
            count.should.equal(0)
        })

        it('does not update the count if the request fails', async function () {
            stubFetch(429, '{"error":"rate limited"}')
            sandbox.stub(nodes, 'update').resolves()
            await modules.refreshDownloads([{ _id: 'test' }])
            sinon.assert.notCalled(nodes.update)
        })
    })

    describe('#downloadFile', function () {
        const content = Buffer.alloc(100000, 'abc')
        let server
        let baseUrl
        let dir
        let filename

        before(function (done) {
            server = http.createServer((req, res) => {
                if (req.url === '/missing') {
                    res.statusCode = 404
                    res.end('Not found')
                } else {
                    res.setHeader('content-length', content.length)
                    if (req.url === '/partial') {
                        res.write(content.subarray(0, 50000), () => setTimeout(() => res.destroy(), 50))
                    } else {
                        res.end(content)
                    }
                }
            }).listen(0, '127.0.0.1', function () {
                baseUrl = `http://127.0.0.1:${server.address().port}`
                done()
            })
        })

        beforeEach(async function () {
            dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-library-test-'))
            filename = path.join(dir, 'file')
        })

        afterEach(async function () {
            await fs.remove(dir)
        })

        after(function (done) {
            server.close(done)
            server.closeAllConnections()
        })

        it('saves the file', async function () {
            await npm.downloadFile(baseUrl + '/file', filename)
            const saved = await fs.readFile(filename)
            saved.equals(content).should.be.true()
        })

        ;['/missing', '/partial'].forEach(url => {
            it(`does not leave a file behind for ${url}`, async function () {
                await npm.downloadFile(baseUrl + url, filename).should.be.rejectedWith({ doNotRemove: true })
                fs.existsSync(filename).should.be.false()
            })
        })
    })

    describe('refreshing a known module', function () {
        beforeEach(function () {
            sandbox.stub(nodes, 'get').resolves({ _id: 'test', 'dist-tags': { latest: '1.0.0' } })
            sandbox.stub(nodes, 'remove').resolves()
            sandbox.stub(nodes, 'update').resolves()
            sandbox.stub(events, 'add').resolves()
        })

        it('removes it if it is not on npm', async function () {
            stubFetch(404, '{"error":"Not found"}')
            const results = await modules.refreshModule('test')
            results[0].state.should.equal('rejected')
            sinon.assert.calledOnceWithExactly(nodes.remove, 'test')
        })

        it('does not remove it if npm returns an error', async function () {
            stubFetch(503, 'Service Unavailable')
            const results = await modules.refreshModule('test')
            results[0].state.should.equal('rejected')
            sinon.assert.notCalled(nodes.remove)
        })

        it('does not remove it if the tarball cannot be downloaded', async function () {
            const name = 'flow-library-test-module'
            sandbox.stub(global, 'fetch').callsFake(async url => {
                if (url.endsWith('.tgz')) {
                    return new Response('<html>', { status: 503 })
                }
                return Response.json({
                    name,
                    'dist-tags': { latest: '2.0.0' },
                    versions: { '2.0.0': { keywords: ['node-red'], dist: { tarball: `https://example.com/${name}-2.0.0.tgz` } } }
                })
            })
            const results = await modules.refreshModule(name)
            results[0].reason.message.should.equal('request to npm failed: status 503')
            sinon.assert.notCalled(nodes.remove)
            await fs.remove(path.join(os.tmpdir(), 'flow-library', name))
        })
    })
})

describe('events', function () {
    let originalEvents

    beforeEach(function () {
        originalEvents = db.events
        db.events = { insertOne: sandbox.stub().resolves() }
    })

    afterEach(function () {
        db.events = originalEvents
        sandbox.restore()
    })

    it('does not fail if Slack cannot be reached', async function () {
        const settings = require('../../config')
        sandbox.stub(settings, 'slack').value({ webhook: 'https://example.com/webhook' })
        const fetch = sandbox.stub(global, 'fetch').rejects(new TypeError('fetch failed'))
        await events.add({ action: 'update', module: 'test' })
        sinon.assert.calledOnce(fetch)
        fetch.firstCall.args[0].should.equal('https://example.com/webhook')
        JSON.parse(fetch.firstCall.args[1].body).attachments[0].color.should.equal('good')
    })
})
