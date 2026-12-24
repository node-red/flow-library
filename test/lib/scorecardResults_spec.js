/* eslint-disable n/no-unpublished-require */
// eslint-disable-next-line no-unused-vars
const should = require('should')

const { getResults } = require('../../lib/scorecardResults')

describe('scorecard results', function () {
    it('passes every rule that is met', function () {
        getResults({ package: { name: 'a' }, P01: { test: true }, D02: { test: true } })
            .should.eql({ P01: 'pass', D02: 'pass' })
    })

    it('fails the required rules and warns about the rest', function () {
        const card = {}
        const rules = ['P01', 'P03', 'P04', 'P05', 'P06', 'P07', 'N01', 'N02', 'D01', 'D02', 'D03']
        rules.forEach(rule => { card[rule] = { test: false } })
        const results = getResults(card)
        Object.keys(results).should.eql(rules)
        rules.filter(rule => results[rule] === 'fail').should.eql(['P01', 'P04', 'P05', 'P06', 'P07', 'D02'])
        rules.filter(rule => results[rule] === 'warn').should.eql(['P03', 'N01', 'N02', 'D01', 'D03'])
    })

    it('warns about a required rule when the scorecard asks for a warning', function () {
        getResults({ P04: { test: false, warn: true }, P06: { test: false, warn: true, version: '^4.0.0' } })
            .should.eql({ P04: 'warn', P06: 'warn' })
    })

    it('keeps the original results for a scorecard from before P08 was removed', function () {
        getResults({ P04: { test: false }, P06: { test: false }, P07: { test: false, version: '>=24' }, P08: { test: false } })
            .should.eql({ P04: 'fail', P06: 'warn', P07: 'warn' })
    })
})
