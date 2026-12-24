/* eslint-disable n/no-unpublished-require */
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')

const settings = require('../../config')
const mastodon = require('../../lib/mastodon')

const sandbox = sinon.createSandbox()

describe('mastodon', function () {
    let fetch

    beforeEach(function () {
        fetch = sandbox.stub(global, 'fetch').callsFake(async () => new Response('{}'))
    })

    afterEach(function () {
        sandbox.restore()
    })

    ;['https://example.com/api/v1/', 'https://example.com/api/v1'].forEach(url => {
        it(`posts a public status using ${url}`, async function () {
            sandbox.stub(settings, 'mastodon').value({ url, token: 'test-token' })
            await mastodon.postStatus('📦 a & b\n\n#1')
            sinon.assert.calledOnce(fetch)
            const request = new Request(...fetch.firstCall.args)
            request.method.should.equal('POST')
            request.url.should.equal('https://example.com/api/v1/statuses')
            request.headers.get('authorization').should.equal('Bearer test-token')
            const body = await request.formData()
            Object.fromEntries(body).should.eql({ status: '📦 a & b\n\n#1', visibility: 'public' })
        })
    })

    it('does nothing if it is not configured', async function () {
        sandbox.stub(settings, 'mastodon').value({ url: '', token: '' })
        await mastodon.postStatus('test')
        sinon.assert.notCalled(fetch)
    })

    it('rejects if the status is not accepted', async function () {
        sandbox.stub(settings, 'mastodon').value({ url: 'https://example.com/api/v1/', token: 'test-token' })
        fetch.callsFake(async () => new Response('{"error":"The access token is invalid"}', { status: 401 }))
        await mastodon.postStatus('test').should.be.rejectedWith(/status 401.*access token is invalid/)
    })
})
