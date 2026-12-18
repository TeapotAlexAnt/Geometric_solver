#include "GeomSolver.hpp"
#include "HelperFunctions.hpp"
#include <algorithm>
#include <cmath>
#include <iterator>
#include <unordered_map>

namespace cad {

namespace {

using Indices = std::unordered_map<int, int>;
constexpr double pi = 3.14159265358979323846;
constexpr double min_length = 1e-6;
constexpr double angle_tolerance = 1e-5; // радианы

struct Direction {
    int a, b;
    double x, y;

    Direction(const Restriction& r, int offset, const Indices& indices, const std::vector<double>& p)
        : a(indices.at(r.p_ids[offset])), b(indices.at(r.p_ids[offset + 1])), x(p[b] - p[a]),
          y(p[b + 1] - p[a + 1]) {}

    bool defined(double minimum = min_length) const {
        const double length = std::hypot(x, y);
        return std::isfinite(length) && length > minimum;
    }

    void rotate(std::vector<double>& p, double angle) const {
        const double dx = (std::cos(angle) * x - std::sin(angle) * y - x) / 2;
        const double dy = (std::sin(angle) * x + std::cos(angle) * y - y) / 2;
        p[a] -= dx;
        p[a + 1] -= dy;
        p[b] += dx;
        p[b + 1] += dy;
    }
};

bool angular(RestrictionType type) {
    return type == RestrictionType::ANGLE || type == RestrictionType::PERPENDICULAR ||
           type == RestrictionType::PARALLEL;
}

// Угловая ошибка не зависит от произведения длин. Для параллельности
// выбираем ближайшее из двух допустимых направлений.
double rotationToTarget(const Restriction& r, const Direction& u, const Direction& v) {
    const double current = std::atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y);
    double target = r.value * pi / 180;
    if (r.type == RestrictionType::PERPENDICULAR) target = pi / 2;
    if (r.type == RestrictionType::PARALLEL) target = std::abs(current) > pi / 2 ? pi : 0;
    return std::copysign(target, current) - current;
}

bool validDirection(const Restriction& r, const Indices& indices, const std::vector<double>& p,
                    const std::vector<double>& original) {
    // Дополнительно к численному нулю исключаем потерю почти всей исходной длины
    // на масштабе, где редактор округляет результат до 0,0 мм.
    const auto usable = [&](const Direction& d) {
        const double length =
            std::hypot(original[d.b] - original[d.a], original[d.b + 1] - original[d.a + 1]);
        return d.defined(std::clamp(length * 0.05, min_length, 0.05));
    };
    if (r.type == RestrictionType::POINT_ON_LINE) return usable(Direction(r, 1, indices, p));
    if (!angular(r.type)) return true;
    const Direction u(r, 0, indices, p), v(r, 2, indices, p);
    return usable(u) && usable(v) && std::abs(rotationToTarget(r, u, v)) <= angle_tolerance;
}

} // namespace

OptimizeResult GeomSolver::solve(GeomRepository& repo, const std::vector<Restriction>& extra_restrictions,
                                 const std::vector<PointMoveTarget>& move_targets) {
    Indices pointIdToVarIdx;
    std::vector<double> initial_params;
    std::vector<std::vector<int>> point_groups;
    for (const auto& point : repo.points) {
        pointIdToVarIdx.emplace(point->id, static_cast<int>(initial_params.size()));
        initial_params.insert(initial_params.end(), {point->x, point->y});
        point_groups.push_back({point->id});
    }

    // Курсор сдвигает опорную геометрию всей вершины. Группы не меняют индексы
    // неизвестных и не заменяют уравнения совпадения.
    auto reference_params = initial_params;
    if (!move_targets.empty()) {
        std::unordered_map<int, const PointMoveTarget*> targets;
        for (const auto& target : move_targets) {
            if (std::isfinite(target.x) && std::isfinite(target.y)) targets.emplace(target.point_id, &target);
        }
        for (const auto& group : HelperFunctions::groupCoincidentPoints(repo, extra_restrictions)) {
            for (const auto* source : group) {
                const auto it = targets.find(source->id);
                if (it == targets.end()) continue;
                const auto& target = *it->second;
                for (const auto* point : group) {
                    const int i = pointIdToVarIdx.at(point->id);
                    reference_params[i] = target.x + (point->x - source->x);
                    reference_params[i + 1] = target.y + (point->y - source->y);
                }
                break;
            }
        }
    }

    std::vector<const Restriction*> equations;
    int total_eqs = 0;
    const auto collect = [&](const std::vector<Restriction>& restrictions) {
        for (const auto& restriction : restrictions) {
            equations.push_back(&restriction);
            total_eqs += restriction.equationCount();
        }
    };
    collect(repo.restrictions);
    collect(extra_restrictions);

    auto evaluate = [&](const std::vector<double>& params, std::vector<double>& residuals,
                        SparseMatrix& gradients) {
        residuals.reserve(total_eqs);
        gradients.reserve(total_eqs);
        std::vector<double> local_residuals;
        SparseMatrix local_gradients;
        std::vector<std::map<int, SparseRow>> hessians;
        for (const auto* restriction : equations) {
            restriction->evaluateAnalytical(params, pointIdToVarIdx, local_residuals, local_gradients,
                                            hessians);
            residuals.insert(residuals.end(), local_residuals.begin(), local_residuals.end());
            gradients.insert(gradients.end(), std::make_move_iterator(local_gradients.begin()),
                             std::make_move_iterator(local_gradients.end()));
        }
    };

    const auto optimize = [&](const std::vector<double>& start, int iterations) {
        auto result = CoreAlgo::optimize(evaluate, start, total_eqs, iterations, 1e-6, reference_params);
        for (const auto* r : equations) {
            if (!validDirection(*r, pointIdToVarIdx, result.final_params, initial_params)) {
                result.invalid_directions.push_back(r->id);
                result.converged = false;
            }
        }
        return result;
    };

    auto result = optimize(initial_params, 60);
    if (!result.invalid_directions.empty()) {
        // При параллельных векторах градиент скалярного произведения направлен вдоль
        // отрезков. Меняем только старт Ньютона, сохраняя исходную цель.
        auto seed = initial_params;
        for (const auto* r : equations) {
            if (!angular(r->type)) continue;
            const Direction u(*r, 0, pointIdToVarIdx, seed), v(*r, 2, pointIdToVarIdx, seed);
            if (!u.defined() || !v.defined()) continue;
            const double turn = rotationToTarget(*r, u, v);
            if (std::abs(turn) <= angle_tolerance) continue;
            u.rotate(seed, -turn / 2);
            v.rotate(seed, turn / 2);
        }
        if (seed != initial_params) {
            auto retry = optimize(seed, 60);
            // У минимума с нулевой длиной может не быть допустимого направления.
            // Сохраняем повёрнутую конфигурацию только если она сама удовлетворяет
            // всем уравнениям. При нуле итераций строится только снимок.
            if (!retry.converged) {
                auto projected = optimize(seed, 0);
                if (projected.converged) {
                    projected.iterations = retry.iterations;
                    retry = std::move(projected);
                }
            }
            retry.iterations += result.iterations;
            result = std::move(retry);
        }
    }

    if (!result.converged) {
        // При конфликте матрица и невязки должны соответствовать сохранённому эскизу.
        auto diagnostics = optimize(initial_params, 0);
        diagnostics.converged = false;
        diagnostics.iterations = result.iterations;
        result = std::move(diagnostics);
    } else {
        for (auto& point : repo.points) {
            const int i = pointIdToVarIdx.at(point->id);
            point->x = result.final_params[i];
            point->y = result.final_params[i + 1];
        }
    }
    result.point_groups = std::move(point_groups);
    return result;
}

} // namespace cad
