# Fast path: npm ci, then make viewer uses the archived V4 field.
# Numerical jobs and report generation are explicit targets.
.PHONY: viewer site smoke check-data check-v4 f1-v4 ahmed-v4 timing
viewer:
	node tools/build.mjs --v4

site:
	python3 site/build.py

smoke:
	$(MAKE) -f v4/Makefile solver-v4
	python3 tools/check.py --v4 --smoke

check-data:
	python3 tests/snapshot.py

check-v4:
	$(MAKE) -C ahmed -f v4/Makefile regression

ahmed-v4:
	$(MAKE) -C ahmed -f v4/Makefile all

timing:
	$(MAKE) -C ahmed -f v4/Makefile timing

f1-v4:
	$(MAKE) -f v4/Makefile viewer

# Earlier discretization tests. These do not validate the F1 vehicle.
.PHONY: verify pressure
CXX ?= c++
CXXFLAGS ?= -O3 -std=c++17 -ffp-contract=fast
ifeq ($(shell uname),Darwin)
  CXXFLAGS += -mcpu=native
else
  CXXFLAGS += -march=native -fopenmp
endif
tests/%-v1: tests/%.cpp src/solver_v1.cpp src/geometry.h
	$(CXX) $(CXXFLAGS) -DABC_V1 -DBASELINE $< -o $@
tests/%-v2: tests/%.cpp src/solver.cpp src/multigrid.h src/geometry.h
	$(CXX) $(CXXFLAGS) $< -o $@

verify: tests/abc-v1 tests/abc-v2 tests/vortex-v1 tests/vortex-v2
	@set -e; for exe in $^; do ./$$exe; done
pressure: tests/pressure-v1 tests/pressure-v2
	@set -e; for exe in $^; do ./$$exe 16; done

# Regenerate the two matched inputs for site/slices.py --root scratch
# without mutating frozen V3 metadata or the V4 visualization cache.
.PHONY: pair-fields
solver-v3: src/solver_v3.cpp src/solver.cpp src/geometry.h src/multigrid.h src/wall_stress.h
	$(CXX) $(CXXFLAGS) $< -o $@

pair-fields: solver-v3
	$(MAKE) -f v4/Makefile solver-v4
	mkdir -p scratch/v3/data scratch/v4/data
	./solver-v3 24 2700 50 scratch/v3/data car .30 >scratch/v3/data/log.txt
	./solver-v4 24 2700 50 scratch/v4/data car .30 >scratch/v4/data/log.txt
