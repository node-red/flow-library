const path = require('path')

const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3')
const fs = require('fs-extra')

const settings = require('../config')

const { iconBucket, accessKeyId, secretAccessKey, region } = settings.aws || {}

const s3 = new S3Client({
    region: region || undefined,
    // If not provided, the sdk looks for credentials in the environment
    credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined
})

const CONTENT_TYPES = {
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif'
}

/**
 * Get the public url of an object. These are stored in the database, so the format
 * must not change.
 */
function getObjectUrl (key) {
    const encodedKey = key.split('/').map(part => {
        // Also encode the characters encodeURIComponent does not, as S3 does
        return encodeURIComponent(part).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    }).join('/')
    return `https://${iconBucket}.s3.${region}.amazonaws.com/${encodedKey}`
}

/**
 * Upload an icon
 * @param {String} pathToFile the file to upload
 * @param {String} key the key to store it under
 * @returns {String} the public url of the icon
 */
async function upload (pathToFile, key) {
    await s3.send(new PutObjectCommand({
        Bucket: iconBucket,
        Key: key,
        Body: await fs.readFile(pathToFile),
        ContentType: CONTENT_TYPES[path.extname(pathToFile).toLowerCase()]
    }))
    return getObjectUrl(key)
}

module.exports = {
    upload
}
