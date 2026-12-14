CXX ?= c++
CXXFLAGS ?= -O3 -std=c++17 -ffp-contract=fast
ifeq ($(shell uname),Darwin)
  CXXFLAGS += -mcpu=native
else
  CXXFLAGS += -march=native -fopenmp
endif

PYTHON ?= python3
SOURCES := src/main.cpp $(wildcard src/*.h)

.PHONY: all simulate smoke benchmark site
all: scratch/solver

scratch/solver scratch/serial: $(SOURCES) Makefile
	mkdir -p scratch
	$(CXX) $(CXXFLAGS) $(if $(filter scratch/serial,$@),-DCFD_SERIAL) src/main.cpp -o $@

# Never overwrite the archived field or timings under data/.
simulate: scratch/solver
	./scratch/solver 24 2700 50 scratch/run car .30
	$(PYTHON) tools/pack.py scratch/run

smoke: scratch/solver
	$(PYTHON) tests/smoke.py

benchmark: scratch/solver scratch/serial
	$(PYTHON) tools/benchmark.py

site:
	npm run build
