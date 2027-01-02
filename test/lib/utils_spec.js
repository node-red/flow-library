/* eslint-disable n/no-unpublished-require */
const should = require('should')

const utils = require('../../lib/utils')

describe('utils', function () {
    describe('#labelColorForBackground', function () {
        it('uses white text on the dark blue background from issue 145', function () {
            utils.labelColorForBackground('#4D6690').should.equal('#ffffff')
        })
        it('uses white text on black and other dark backgrounds', function () {
            utils.labelColorForBackground('#000000').should.equal('#ffffff')
            utils.labelColorForBackground('#333').should.equal('#ffffff')
            utils.labelColorForBackground('rgb(40, 40, 40)').should.equal('#ffffff')
        })
        it('keeps the default dark text on light backgrounds', function () {
            should(utils.labelColorForBackground('#ffffff')).be.null()
            should(utils.labelColorForBackground('#E6E0F8')).be.null()
            should(utils.labelColorForBackground('#ddd')).be.null()
        })
        it('keeps the default dark text when there is no usable colour', function () {
            should(utils.labelColorForBackground(undefined)).be.null()
            should(utils.labelColorForBackground('')).be.null()
            should(utils.labelColorForBackground('not-a-colour')).be.null()
        })
    })
})
