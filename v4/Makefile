# All paths are relative to the project root.
CXX ?= c++
CXXFLAGS ?= -O3 -std=c++17 -ffp-contract=fast
ifeq ($(shell uname),Darwin)
  CXXFLAGS += -mcpu=native
else
  CXXFLAGS += -march=native -fopenmp
endif
solver-v4: src/solver_v4.cpp src/solver.cpp src/multigrid.h src/geometry.h src/wall_stress.h src/aperture.h
	$(CXX) $(CXXFLAGS) $< -o $@
.PHONY: simulate post viewer test film vti
simulate: solver-v4
	mkdir -p v4/data v4/output
	./solver-v4 24 2700 50 v4/data car .30 >v4/data/log.txt
post:
	mkdir -p v4/output
	python3 tools/analysis.py --root v4
	python3 tools/pack.py --v4
	node tools/build.mjs --v4
viewer: simulate
	$(MAKE) -f v4/Makefile post
test: solver-v4
	python3 tools/check.py --v4
film:
	node tools/render.mjs --v4
vti:
	python3 tools/export_vti.py --root v4
	python3 tools/verify_export.py --v4
