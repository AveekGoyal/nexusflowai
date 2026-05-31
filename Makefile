.PHONY: setup start stop restart logs clean

setup:
	@echo "Setting up Nexus Flow AI..."
	@cp -n .env.example .env || true
	@docker compose build
	@docker compose up

start:
	@docker compose up

stop:
	@docker compose down

restart:
	@docker compose down && docker compose up

logs:
	@docker compose logs -f

clean:
	@docker compose down -v --remove-orphans
