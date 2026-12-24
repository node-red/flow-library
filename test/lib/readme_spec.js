/* eslint-disable n/no-unpublished-require */
const os = require('os')
const path = require('path')

const fs = require('fs-extra')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const sinon = require('sinon')
const tar = require('tar')

const events = require('../../lib/events')
const modules = require('../../lib/modules')

const sandbox = sinon.createSandbox()

const NAME = 'flow-library-test-readme'
const NO_README = 'ERROR: No README data found!'

describe('module readme', function () {
    let dir

    beforeEach(async function () {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-library-test-'))
    })

    afterEach(async function () {
        sandbox.restore()
        await fs.remove(dir)
        await fs.remove(path.join(os.tmpdir(), 'flow-library', NAME))
    })

    describe('getReadme', function () {
        ['README.md', 'readme.md', 'Readme.markdown', 'README', 'readme.txt'].forEach(filename => {
            it(`reads ${filename}`, async function () {
                await fs.outputFile(path.join(dir, filename), '# Test')
                const readme = await modules.getReadme(dir)
                readme.should.equal('# Test')
            })
        })

        it('prefers markdown', async function () {
            await fs.outputFile(path.join(dir, 'README'), 'text')
            await fs.outputFile(path.join(dir, 'readme.md'), 'markdown')
            const readme = await modules.getReadme(dir)
            readme.should.equal('markdown')
        })

        it('ignores anything else', async function () {
            await fs.outputFile(path.join(dir, 'README.md', 'file'), 'a directory')
            await fs.outputFile(path.join(dir, 'README.js'), 'not a readme')
            await fs.outputFile(path.join(dir, 'docs', 'README.md'), 'not the main readme')
            const readme = await modules.getReadme(dir)
            readme.should.equal('')
        })

        it('limits the length', async function () {
            await fs.outputFile(path.join(dir, 'README.md'), 'a'.repeat(100000))
            const readme = await modules.getReadme(dir)
            readme.length.should.equal(65536)
        })
    })

    describe('getLatestVersion', function () {
        async function getInfo (npmReadme, files) {
            await fs.outputJson(path.join(dir, 'package', 'package.json'), { name: NAME, version: '1.0.0', 'node-red': { nodes: {} } })
            for (const [name, content] of Object.entries(files)) {
                await fs.outputFile(path.join(dir, 'package', name), content)
            }
            await tar.create({ gzip: true, cwd: dir, file: path.join(dir, 'test.tgz') }, ['package'])
            const tarball = await fs.readFile(path.join(dir, 'test.tgz'))
            sandbox.stub(events, 'add').resolves()
            sandbox.stub(global, 'fetch').callsFake(async url => {
                if (url.endsWith('.tgz')) {
                    return new Response(tarball)
                }
                return Response.json({
                    name: NAME,
                    readme: npmReadme,
                    'dist-tags': { latest: '1.0.0' },
                    time: { '1.0.0': '2026-01-01' },
                    versions: { '1.0.0': { keywords: ['node-red'], dist: { tarball: `https://example.com/${NAME}-1.0.0.tgz` } } }
                })
            })
            return modules.getLatestVersion(NAME)
        }

        ;['', undefined, NO_README].forEach(npmReadme => {
            it(`uses the readme in the package if npm returns ${JSON.stringify(npmReadme)}`, async function () {
                const info = await getInfo(npmReadme, { 'README.md': '# From the package' })
                info.readme.should.equal('# From the package')
            })
        })

        it('uses the readme from npm if there is one', async function () {
            const info = await getInfo('# From npm', { 'README.md': '# From the package' })
            info.readme.should.equal('# From npm')
        })

        it('accepts a module if npm has an empty readme and it does not have one', async function () {
            const info = await getInfo('', {})
            info.readme.should.equal('')
        })

        it('rejects a module if npm says it does not have a readme and it does not have one', async function () {
            await getInfo(NO_README, {}).should.be.rejectedWith(/missing README/)
        })
    })
})
