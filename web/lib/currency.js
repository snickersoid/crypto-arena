// Единое место названия внутренней валюты (рабочее: Arena Points). Менять в lib/currency.json
import c from "./currency.json";
export const CURRENCY = c.name, TICKER = c.ticker;
// токен из API/БД ("CROWN" = внутренний код) -> отображаемый тикер
export const tk = t => (t === "CROWN" || !t ? TICKER : t);
