#!/bin/sh
# сборка (статика) и выкладка на 89
set -e
cd /root/projects/arena-web
NODE_OPTIONS=--max-old-space-size=2500 nice -n 10 npx next build > /tmp/arena-build.log 2>&1 || { tail -30 /tmp/arena-build.log; exit 1; }
tar czf /tmp/arena-out.tgz -C out .
scp -q /tmp/arena-out.tgz root@<SERVER_IP>:/tmp/arena-out.tgz
ssh root@<SERVER_IP> "rm -rf /var/www/arena-app.new && mkdir /var/www/arena-app.new && tar xzf /tmp/arena-out.tgz -C /var/www/arena-app.new && rm -rf /var/www/arena-app.old && mv /var/www/arena-app /var/www/arena-app.old && mv /var/www/arena-app.new /var/www/arena-app"
echo deployed
