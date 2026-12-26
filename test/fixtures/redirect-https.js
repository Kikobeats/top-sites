'use strict'

const https = require('https')
const http = require('http')

https.request = (url, options, callback) =>
  http.request(
    new URL(url.pathname + url.search, process.env.STUB_ORIGIN),
    { ...options, agent: undefined },
    callback
  )
