'use strict'
exports.sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
