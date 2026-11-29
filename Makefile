# One-command local demo. Works on macOS, Linux and Windows (GNU make).
#
#   make run           start everything: Docker stack, Ollama, dashboard, Buggy Shop; opens the browser
#   make stop          stop all containers and dev servers (data is kept)
#   make restart       stop, then run
#   make reset         clear all demo issues (stack must be running)
#   make wipe          stop and delete the database
#   make logs          follow the backend logs
#   make check         run every check (QUICK=1 skips the Docker steps)
#
# Options for `make run`: AI=0 (skip Ollama and Issue Insights), RESET=1 (clear issues), NO_OPEN=1 (no browser)

AI ?= 1
WITH_AI := $(filter-out 0,$(AI))

.DEFAULT_GOAL := help
.PHONY: help run stop restart reset wipe logs check

ifeq ($(OS),Windows_NT)
  PS     := powershell -NoProfile -ExecutionPolicy Bypass -File
  START  := $(PS) scripts/start.ps1 $(if $(WITH_AI),-Ai) $(if $(RESET),-Reset) $(if $(NO_OPEN),-NoOpen)
  STOP   := $(PS) scripts/stop.ps1
  WIPE   := $(PS) scripts/stop.ps1 -WipeData
  CHECK  := $(PS) scripts/check.ps1 $(if $(QUICK),-Quick)
else
  START  := bash scripts/start.sh $(if $(WITH_AI),--ai) $(if $(RESET),--reset) $(if $(NO_OPEN),--no-open)
  STOP   := bash scripts/stop.sh
  WIPE   := bash scripts/stop.sh --wipe-data
  CHECK  := bash scripts/check.sh $(if $(QUICK),--quick)
endif

help:
	@echo "make run      start the whole demo, with Issue Insights (AI=0, RESET=1, NO_OPEN=1)"
	@echo "make stop     stop containers and dev servers (data kept)"
	@echo "make restart  stop, then run"
	@echo "make reset    clear demo issues"
	@echo "make wipe     stop and delete the database"
	@echo "make logs     follow backend logs"
	@echo "make check    run every check (QUICK=1 skips Docker)"

run:
	$(START)

stop:
	$(STOP)

restart: stop run

reset:
	docker compose exec -T web python manage.py reset_demo

wipe:
	$(WIPE)

logs:
	docker compose logs -f web worker buggy-shop-api

check:
	$(CHECK)
