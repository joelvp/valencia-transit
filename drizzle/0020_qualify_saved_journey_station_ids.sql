-- Station ids are now `<network>:<code>`; every id saved so far belongs to Metrovalencia.
UPDATE saved_journeys
SET origin_station_id = 'metrovalencia:' || origin_station_id
WHERE position(':' in origin_station_id) = 0;--> statement-breakpoint
UPDATE saved_journeys
SET destination_station_id = 'metrovalencia:' || destination_station_id
WHERE position(':' in destination_station_id) = 0;
