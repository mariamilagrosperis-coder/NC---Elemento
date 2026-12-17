-- Historial y auditoría inmutables: ningún usuario de la aplicación puede modificarlos ni borrarlos.
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % es de solo inserción (auditoría inmutable)', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER ticket_history_immutable BEFORE UPDATE ON ticket_history FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
-- Las aprobaciones solo admiten marcar invalidación; la decisión original nunca cambia.
CREATE OR REPLACE FUNCTION approvals_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'No se pueden eliminar aprobaciones'; END IF;
  IF NEW.decision <> OLD.decision OR NEW.approver_id <> OLD.approver_id OR NEW.created_at <> OLD.created_at
     OR COALESCE(NEW.comment,'') <> COALESCE(OLD.comment,'') THEN
    RAISE EXCEPTION 'Las decisiones de aprobación no pueden modificarse retroactivamente';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER approvals_immutable BEFORE UPDATE OR DELETE ON approvals FOR EACH ROW EXECUTE FUNCTION approvals_guard();
