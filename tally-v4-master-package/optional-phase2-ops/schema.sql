-- Optional Phase 2 Post-Hackathon Historical Indexer Schema (NOT needed for MVP)
CREATE TABLE IF NOT EXISTS invoices_index (
    invoice_id          BIGINT PRIMARY KEY,
    supplier_wallet     VARCHAR(42) NOT NULL,
    client_wallet       VARCHAR(42) NOT NULL,
    face_value_atomic   NUMERIC(36, 0) NOT NULL,
    pricing_tier        SMALLINT NOT NULL CHECK (pricing_tier IN (1, 2)),
    doc_sha256          VARCHAR(66) NOT NULL UNIQUE,
    tape_relay_cid      TEXT NOT NULL,
    status              VARCHAR(20) NOT NULL,
    due_date            TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
