CXX ?= c++
CXXFLAGS ?= -O3 -std=c++17 -ffp-contract=fast
ifeq ($(shell uname),Darwin)
  CXXFLAGS += -mcpu=native
else
  CXXFLAGS += -march=native -fopenmp
endif
DEPS = src/benchmark.cpp ../src/solver.cpp ../src/multigrid.h ../src/geometry.h ../src/wall_stress.h ../src/aperture.h v4/shape.h
v4/benchmark: v4/benchmark.cpp $(DEPS)
	$(CXX) $(CXXFLAGS) $< -o $@

.PHONY: data test cases analyze regression all
data:
	python3 experiment/fetch.py --all
	python3 v3/holdout/fetch.py
v4/unit: v4/unit.cpp $(DEPS)
	$(CXX) $(CXXFLAGS) $< -o $@
test: data v4/unit
	./v4/unit
cases: data v4/benchmark
	@set -e; for spec in air15:15:25 air12:12:25 air10:10:25 check35:15:35; do \
	  dst=v4/results/$${spec%%:*}; rest=$${spec#*:}; mkdir -p $$dst; \
	  ./v4/benchmark $${rest%%:*} .000015 $$dst $${rest##*:} .30 12 >$$dst/log.txt; tail -1 $$dst/log.txt; done
analyze: data
	python3 v4/compare.py
	python3 v4/report.py
regression: test analyze
	python3 v4/regression.py
all: cases
	$(MAKE) -f v4/Makefile regression

.PHONY: timing
timing: data v4/benchmark
	$(MAKE) -f v3/Makefile v3/benchmark
	python3 v4/time_pair.py
