const crypto = require('crypto')

const express = require('express')
const OAuth2 = require('oauth').OAuth2

const settings = require('../config')
const github = require('../lib/github')
const users = require('../lib/users')
const appUtils = require('../lib/utils')

const oauth = new OAuth2(settings.github.clientId, settings.github.secret, 'https://github.com/', 'login/oauth/authorize', 'login/oauth/access_token')

const app = express()

function login (req, res) {
    if (!req.session.accessToken) {
        if (req.query.return) {
            req.session.returnPath = appUtils.getLocalPath(req.query.return)
        } else {
            delete req.session.returnPath
        }
        // Used to check the callback is for a login started by this session
        req.session.oauthState = crypto.randomBytes(16).toString('hex')
        res.writeHead(303, {
            Location: oauth.getAuthorizeUrl({
                redirect_uri: settings.github.authCallback,
                scope: 'gist',
                state: req.session.oauthState
            })
        })
        res.end()
    } else {
        res.writeHead(302, {
            Location: appUtils.getLocalPath(req.query.return)
        })
        res.end()
    }
}
function logout (req, res) {
    req.session.destroy(function (_) {
        res.redirect('/')
    })
}
function loginCallback (req, res) {
    const expectedState = req.session.oauthState
    // Each state can only be used once
    delete req.session.oauthState
    if (!expectedState || req.query.state !== expectedState) {
        console.log(`Login rejected: invalid state ${req.ip}`)
        res.status(403).send('Login failed. Please try again.')
        return
    }
    if (!req.query.code) {
        res.writeHead(403)
        res.end()
        return
    }
    oauth.getOAuthAccessToken(req.query.code, {}, async function (err, accessToken, refreshToken) {
        if (err) {
            console.log(err)
            res.writeHead(500)
            res.end(err + '')
            return
        }
        if (!accessToken) {
            res.writeHead(403)
            res.end()
            return
        }
        try {
            const user = await github.getAuthedUser(accessToken)
            await users.ensureExists(user.login, user)
            req.session.accessToken = accessToken
            req.session.user = {
                login: user.login,
                avatar_url: user.avatar_url,
                url: user.html_url,
                name: user.name
            }
            res.writeHead(303, {
                Location: appUtils.getLocalPath(req.session.returnPath)
            })
            res.end()
        } catch (err) {
            if (err) {
                res.writeHead(400)
                res.end(err + '')
            }
        }
    })
}

app.get('/login', login)
app.get('/logout', logout)
app.get('/login/callback', loginCallback)

module.exports = app
