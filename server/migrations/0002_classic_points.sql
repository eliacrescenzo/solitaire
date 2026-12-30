-- Normale Runden geben jetzt auch Punkte, bereits gespielte rückwirkend.
UPDATE attempts SET points = CASE
  WHEN pegs = 1 AND center = 1 THEN 100 WHEN pegs = 1 THEN 80 WHEN pegs = 2 THEN 60 WHEN pegs = 3 THEN 45
  WHEN pegs = 4 THEN 30 WHEN pegs = 5 THEN 20 WHEN pegs = 6 THEN 10 ELSE 5 END
WHERE mode = 'classic' AND finished_at IS NOT NULL;
