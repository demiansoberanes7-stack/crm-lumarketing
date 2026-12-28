-- Avisos al momento: un minuto era el plazo mínimo que se podía elegir.
-- Quien haya puesto un plazo mayor lo conserva.
UPDATE "alert_rule" SET "threshold_minutes" = 0
WHERE "threshold_minutes" = 1 AND "event_type" IN ('supply.low','supply.out','production.created','branch.product_out','offer.created','contact.customer','email.received','comment.created','review.created','contract.created','task.completed','survey.answered','team.login','backup.failed','conversation.message','campaign.finished','campaign.failed','team.joined');
