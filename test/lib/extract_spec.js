/* eslint-disable n/no-unpublished-require */
const os = require('os')
const path = require('path')

const fs = require('fs-extra')
// eslint-disable-next-line no-unused-vars
const should = require('should')
const tar = require('tar')

const { extractTarball } = require('../../lib/modules')

describe('extractTarball', function () {
    let dir
    let source
    let destination
    let tarball

    beforeEach(async function () {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-library-test-'))
        source = path.join(dir, 'source')
        destination = path.join(dir, 'destination')
        tarball = path.join(dir, 'module.tgz')
        await fs.ensureDir(destination)
        await fs.outputFile(path.join(source, 'package/package.json'), '{"name":"test"}')
        await fs.outputFile(path.join(source, 'package/nodes/test.html'), '<script></script>')
    })

    afterEach(async function () {
        await fs.remove(dir)
    })

    function createTarball () {
        return tar.create({ file: tarball, gzip: true, cwd: source }, ['package'])
    }

    it('extracts the contents of the package directory', async function () {
        await createTarball()
        await extractTarball(tarball, destination)
        const files = await fs.readdir(destination)
        files.sort().should.eql(['nodes', 'package.json'])
        const html = await fs.readFile(path.join(destination, 'nodes/test.html'), 'utf8')
        html.should.equal('<script></script>')
    })

    it('does not extract links', async function () {
        await fs.symlink('package.json', path.join(source, 'package/symlink'))
        await fs.link(path.join(source, 'package/package.json'), path.join(source, 'package/z-hardlink'))
        await createTarball()
        const types = {}
        await tar.list({ file: tarball, onEntry: entry => { types[entry.path] = entry.type } })
        types.should.have.property('package/symlink', 'SymbolicLink')
        Object.values(types).should.containEql('Link')

        await extractTarball(tarball, destination)
        const files = await fs.readdir(destination)
        files.should.not.containEql('symlink')
        // Only the first of the two hard linked names is a file in the archive
        files.filter(name => ['package.json', 'z-hardlink'].includes(name)).should.have.length(1)
    })

    it('rejects a file that is not a tarball', async function () {
        await fs.writeFile(tarball, '<html></html>')
        await extractTarball(tarball, destination).should.be.rejectedWith({ code: 'TAR_BAD_ARCHIVE' })
    })
})
