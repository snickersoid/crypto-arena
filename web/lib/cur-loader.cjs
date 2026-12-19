// Подстановка названия внутренней валюты на сборке: @CUR@ -> name, @TICK@ -> ticker (см. lib/currency.json)
const c = require("./currency.json");
module.exports = function (src) { return src.replace(/@CUR@/g, c.name).replace(/@TICK@/g, c.ticker); };
