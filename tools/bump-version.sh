#!/bin/sh
# Stamp every local import, stylesheet and data fetch with ?v=<timestamp> so
# browsers fetch fresh files after a deploy (GitHub Pages caches for 10 minutes).
# Run from the repo root before committing a change.
v=$(date +%Y%m%d%H%M)
sed -i -E "s#(\./[a-z]+\.js|js/app\.js|css/style\.css|js/vendor/qrcode\.js|assets/map\.svg|assets/stations\.json)(\?v=[0-9]+)?#\1?v=$v#g" index.html js/*.js
echo "version $v"
