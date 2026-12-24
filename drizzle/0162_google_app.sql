-- App de Google Cloud de la instancia: una sola fila ('default') para el botón «Conectar con Google».
CREATE TABLE IF NOT EXISTS "google_app_config" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"client_id" varchar(255) NOT NULL,
	"client_secret" text NOT NULL,
	"updated_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
