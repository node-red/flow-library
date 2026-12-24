const fs = require('fs')

const currentFile = JSON.parse(fs.readFileSync('catalogue.nodered.org/catalogue.json'))
const newFile = JSON.parse(fs.readFileSync('catalogue.nodered.org/catalogue.json.new'))

const currentModules = JSON.stringify(currentFile.modules)
const newModules = JSON.stringify(newFile.modules)

if (currentModules !== newModules) {
    process.exitCode = 1
}
