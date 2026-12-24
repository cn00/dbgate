export NODE_OPTIONS=--openssl-legacy-provider
nohup yarn start:api 2>&1 > log/api.log &
nohup yarn start:web 2>&1 > log/web.log &
nohup yarn lib       2>&1 > log/lib.log &