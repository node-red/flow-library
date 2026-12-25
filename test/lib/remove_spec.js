/* eslint-disable n/no-unpublished-require */
const os = require('os')
const path = require('path')

const express = require('express')
const fs = require('fs-extra')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const settings = require('../../config')
const events = require('../../lib/events')
const modules = require('../../lib/modules')
const nodes = require('../../lib/nodes')

const sandbox = sinon.createSandbox()

const NODE_DIR = path.join(os.tmpdir(), 'flow-library')
const SCOPE = '@flow-library-test'
const NAME = 'flow-library-test-remove'
const OTHER = `${SCOPE}/other`

describe('removing a module', function () {
    function tarball (name) {
        return path.join(NODE_DIR, name, 'test-1.0.0.tgz')
    }

    beforeEach(async function () {
        sandbox.stub(nodes, 'remove').resolves()
        for (const name of [NAME, `${SCOPE}/${NAME}`, OTHER]) {
            await fs.outputFile(tarball(name), '')
            await fs.outputFile(path.join(NODE_DIR, name, 'package', 'package.json'), '{}')
        }
    })

    afterEach(async function () {
        sandbox.restore()
        await fs.remove(path.join(NODE_DIR, NAME))
        await fs.remove(path.join(NODE_DIR, SCOPE))
    })

    ;[NAME, `${SCOPE}/${NAME}`].forEach(name => {
        it(`deletes the files for ${name}`, async function () {
            await modules.removeModule(name)
            sinon.assert.calledOnceWithExactly(nodes.remove, name)
            fs.existsSync(path.join(NODE_DIR, name)).should.be.false()
            fs.existsSync(tarball(OTHER)).should.be.true()
        })
    })

    it('does not fail if there are no files', async function () {
        await fs.remove(path.join(NODE_DIR, NAME))
        await modules.removeModule(NAME)
        sinon.assert.calledOnce(nodes.remove)
    })

    it('keeps the files if it could not be removed from the database', async function () {
        nodes.remove.rejects(new Error('db error'))
        await modules.removeModule(NAME).should.be.rejectedWith('db error')
        fs.existsSync(tarball(NAME)).should.be.true()
    })

    ;['', '.', '..', '@x/..', '@x/.', '@../..', `${SCOPE}/`, `${SCOPE}/${NAME}/../other`].forEach(name => {
        it(`rejects the name '${name}'`, async function () {
            // Never delete anything for real if the check does not work
            sandbox.stub(fs, 'remove').resolves()
            await modules.removeModule(name).should.be.rejectedWith(/invalid module name/)
            sinon.assert.notCalled(fs.remove)
            sinon.assert.notCalled(nodes.remove)
        })
    })

    Object.entries({
        'not found on npm': [404, {}],
        'unpublished from npm': [200, { time: { unpublished: { versions: ['1.0.0'] } } }],
        'no stable published version': [200, { time: {} }]
    }).forEach(([reason, [status, body]]) => {
        it(`an update removes a module with ${reason}`, async function () {
            sandbox.stub(nodes, 'get').resolves({ _id: NAME, 'dist-tags': { latest: '1.0.0' } })
            sandbox.stub(events, 'add').resolves()
            sandbox.stub(global, 'fetch').callsFake(async () => new Response(JSON.stringify(body), { status }))
            const results = await modules.refreshModule(NAME)
            results[0].state.should.equal('rejected')
            results[0].reason.message.should.equal(`${NAME}: ${reason}. It has been removed from the library.`)
            sinon.assert.calledOnceWithExactly(nodes.remove, NAME)
            fs.existsSync(path.join(NODE_DIR, NAME)).should.be.false()
        })
    })

    it('an update does not remove a module if npm returns an error', async function () {
        sandbox.stub(nodes, 'get').resolves({ _id: NAME, 'dist-tags': { latest: '1.0.0' } })
        sandbox.stub(global, 'fetch').callsFake(async () => new Response('{}', { status: 503 }))
        const results = await modules.refreshModule(NAME)
        results[0].reason.message.should.equal('request to npm failed: status 503')
        sinon.assert.notCalled(nodes.remove)
        fs.existsSync(tarball(NAME)).should.be.true()
    })

    it('DELETE /node deletes the files', async function () {
        sandbox.stub(settings, 'admins').value(['test-admin'])
        const app = express()
        app.use((req, res, next) => { req.session = { user: { login: 'test-admin', isAdmin: true } }; next() })
        app.use(require('../../routes/nodes'))
        const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        try {
            const name = `${SCOPE}/${NAME}`
            const response = await fetch(`http://127.0.0.1:${server.address().port}/node/${name}`, { method: 'DELETE', redirect: 'manual' })
            response.status.should.equal(303)
            sinon.assert.calledOnceWithExactly(nodes.remove, name)
            fs.existsSync(path.join(NODE_DIR, name)).should.be.false()
        } finally {
            server.closeAllConnections()
            server.close()
        }
    })
})
