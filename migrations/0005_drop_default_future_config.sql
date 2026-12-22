-- Dawniej samo otwarcie roku zapisywało mu domyślne limity (26/24/0). Teraz rok bez
-- wiersza dziedziczy ustawienia i niewykorzystany urlop z poprzedniego, więc te
-- nietknięte wiersze trzeba usunąć, żeby go nie blokowały.
DELETE FROM year_config
WHERE year >= 2027 AND vacation_limit = 26 AND ho_limit = 24 AND vacation_carried_over = 0;
