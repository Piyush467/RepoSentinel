-- CreateIndex
CREATE INDEX "code_reviews_owner_id_created_at_idx" ON "code_reviews"("owner_id", "created_at");

-- CreateIndex
CREATE INDEX "scan_findings_repository_id_created_at_idx" ON "scan_findings"("repository_id", "created_at");
