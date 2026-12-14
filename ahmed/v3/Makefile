# Run from ahmed/ with make -f v3/Makefile
CXX ?= c++
CXXFLAGS ?= -O3 -std=c++17 -ffp-contract=fast
ifeq ($(shell uname),Darwin)
  CXXFLAGS += -mcpu=native
else
  CXXFLAGS += -march=native -fopenmp
endif
v3/benchmark: v3/benchmark.cpp src/benchmark.cpp ../src/solver.cpp ../src/multigrid.h ../src/geometry.h ../src/wall_stress.h
	$(CXX) $(CXXFLAGS) v3/benchmark.cpp -o $@

.PHONY: test
v3/unit: v3/unit.cpp ../src/wall_stress.h ../src/solver.cpp ../src/multigrid.h ../src/geometry.h
	$(CXX) $(CXXFLAGS) v3/unit.cpp -o $@
test: v3/unit
	./v3/unit
