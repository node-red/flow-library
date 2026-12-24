/* eslint-disable n/no-unpublished-require */
const os = require('os')
const path = require('path')

const { S3Client } = require('@aws-sdk/client-s3')
const fs = require('fs-extra')
const should = require('should')
const sinon = require('sinon')

const settings = require('../../config')

const sandbox = sinon.createSandbox()

describe('aws', function () {
    const modulePath = require.resolve('../../lib/aws')
    let aws
    let send
    let dir

    beforeEach(async function () {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-library-test-'))
        send = sandbox.stub(S3Client.prototype, 'send').resolves({})
        sandbox.stub(settings, 'aws').value({ iconBucket: 'test-bucket', region: 'eu-west-2', accessKeyId: 'id', secretAccessKey: 'secret' })
        // The settings are read when the module is loaded
        delete require.cache[modulePath]
        aws = require('../../lib/aws')
    })

    afterEach(async function () {
        delete require.cache[modulePath]
        sandbox.restore()
        await fs.remove(dir)
    })

    Object.entries({
        'icon.svg': 'image/svg+xml',
        'icon.PNG': 'image/png',
        'icon.jpg': 'image/jpeg',
        'icon.gif': 'image/gif'
    }).forEach(([filename, contentType]) => {
        it(`uploads ${filename} as ${contentType}`, async function () {
            const file = path.join(dir, filename)
            await fs.writeFile(file, 'content')
            await aws.upload(file, 'nodes/test/type')
            const { input } = send.firstCall.args[0]
            input.Body.toString().should.equal('content')
            input.should.have.properties({ Bucket: 'test-bucket', Key: 'nodes/test/type', ContentType: contentType })
        })
    })

    it('returns the url of the icon', async function () {
        const file = path.join(dir, 'icon.svg')
        await fs.writeFile(file, 'content')
        const url = await aws.upload(file, "nodes/@scope/name/my node (1)!'*")
        url.should.equal('https://test-bucket.s3.eu-west-2.amazonaws.com/nodes/%40scope/name/my%20node%20%281%29%21%27%2A')
    })

    it('rejects if the upload fails', async function () {
        const file = path.join(dir, 'icon.svg')
        await fs.writeFile(file, 'content')
        send.rejects(new Error('Access Denied'))
        await aws.upload(file, 'nodes/test/type').should.be.rejectedWith('Access Denied')
    })

    it('can be loaded if aws is not configured', function () {
        sandbox.stub(settings, 'aws').value(undefined)
        delete require.cache[modulePath]
        should.doesNotThrow(() => require('../../lib/aws'))
    })
})
