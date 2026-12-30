import AppIntents
import WidgetKit

struct CardSelection: AppEntity {
 static var typeDisplayRepresentation: TypeDisplayRepresentation = "Text Card"
 static var defaultQuery = CardSelectionQuery()
 var id: String
 var name: String
 var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct CardSelectionQuery: EntityQuery {
 private func cached() -> [CardSelection] {
  [CardSelection(id: "__default__", name: "Default Text Card")] + (AgentShared.snapshot()?.widgetInstances ?? [])
   .filter { $0.kind == "botCard" }.map { CardSelection(id: $0.id, name: $0.name) }
 }
 func entities(for identifiers: [String]) async throws -> [CardSelection] {
  let items = cached()
  return identifiers.map { id in items.first { $0.id == id } ?? CardSelection(id: id, name: "Unavailable — choose another") }
 }
 func suggestedEntities() async throws -> [CardSelection] {
  try? await AgentShared.refresh()
  return cached()
 }
 func defaultResult() async -> CardSelection? { CardSelection(id: "__default__", name: "Default Text Card") }
}
struct SelectCardIntent: WidgetConfigurationIntent {
 static var title: LocalizedStringResource = "Choose Text Card"
 static var description = IntentDescription("Choose the named content this widget displays. Your agent can update it independently.")
 @Parameter(title: "Content") var content: CardSelection?
 init() {}
}

struct MetricSelection: AppEntity {
 static var typeDisplayRepresentation: TypeDisplayRepresentation = "Metric"
 static var defaultQuery = MetricSelectionQuery()
 var id: String
 var name: String
 var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct MetricSelectionQuery: EntityQuery {
 private func cached() -> [MetricSelection] {
  [MetricSelection(id: "__default__", name: "Default Metric")] + (AgentShared.snapshot()?.widgetInstances ?? [])
   .filter { $0.kind == "metric" }.map { MetricSelection(id: $0.id, name: $0.name) }
 }
 func entities(for identifiers: [String]) async throws -> [MetricSelection] {
  let items = cached()
  return identifiers.map { id in items.first { $0.id == id } ?? MetricSelection(id: id, name: "Unavailable — choose another") }
 }
 func suggestedEntities() async throws -> [MetricSelection] {
  try? await AgentShared.refresh()
  return cached()
 }
 func defaultResult() async -> MetricSelection? { MetricSelection(id: "__default__", name: "Default Metric") }
}
struct SelectMetricIntent: WidgetConfigurationIntent {
 static var title: LocalizedStringResource = "Choose Metric"
 static var description = IntentDescription("Choose the named content this widget displays. Your agent can update it independently.")
 @Parameter(title: "Content") var content: MetricSelection?
 init() {}
}

struct ChartSelection: AppEntity {
 static var typeDisplayRepresentation: TypeDisplayRepresentation = "Chart"
 static var defaultQuery = ChartSelectionQuery()
 var id: String
 var name: String
 var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct ChartSelectionQuery: EntityQuery {
 private func cached() -> [ChartSelection] {
  [ChartSelection(id: "__default__", name: "Default Chart")] + (AgentShared.snapshot()?.widgetInstances ?? [])
   .filter { $0.kind == "chart" }.map { ChartSelection(id: $0.id, name: $0.name) }
 }
 func entities(for identifiers: [String]) async throws -> [ChartSelection] {
  let items = cached()
  return identifiers.map { id in items.first { $0.id == id } ?? ChartSelection(id: id, name: "Unavailable — choose another") }
 }
 func suggestedEntities() async throws -> [ChartSelection] {
  try? await AgentShared.refresh()
  return cached()
 }
 func defaultResult() async -> ChartSelection? { ChartSelection(id: "__default__", name: "Default Chart") }
}
struct SelectChartIntent: WidgetConfigurationIntent {
 static var title: LocalizedStringResource = "Choose Chart"
 static var description = IntentDescription("Choose the named content this widget displays. Your agent can update it independently.")
 @Parameter(title: "Content") var content: ChartSelection?
 init() {}
}

struct GridSelection: AppEntity {
 static var typeDisplayRepresentation: TypeDisplayRepresentation = "Button Grid"
 static var defaultQuery = GridSelectionQuery()
 var id: String
 var name: String
 var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct GridSelectionQuery: EntityQuery {
 private func cached() -> [GridSelection] {
  [GridSelection(id: "__default__", name: "Default Button Grid")] + (AgentShared.snapshot()?.widgetInstances ?? [])
   .filter { $0.kind == "buttonGrid" }.map { GridSelection(id: $0.id, name: $0.name) }
 }
 func entities(for identifiers: [String]) async throws -> [GridSelection] {
  let items = cached()
  return identifiers.map { id in items.first { $0.id == id } ?? GridSelection(id: id, name: "Unavailable — choose another") }
 }
 func suggestedEntities() async throws -> [GridSelection] {
  try? await AgentShared.refresh()
  return cached()
 }
 func defaultResult() async -> GridSelection? { GridSelection(id: "__default__", name: "Default Button Grid") }
}
struct SelectGridIntent: WidgetConfigurationIntent {
 static var title: LocalizedStringResource = "Choose Button Grid"
 static var description = IntentDescription("Choose the named content this widget displays. Your agent can update it independently.")
 @Parameter(title: "Content") var content: GridSelection?
 init() {}
}

enum WidgetSelections {
 static func current() async throws -> [[String: String]] {
  let configurations: [WidgetInfo] = try await withCheckedThrowingContinuation { continuation in
   WidgetCenter.shared.getCurrentConfigurations { continuation.resume(with: $0.mapError { $0 as Error }) }
  }
  return configurations.compactMap { info in
   let id: String?
   switch info.kind {
   case "botCard": id = info.widgetConfigurationIntent(of: SelectCardIntent.self)?.content?.id
   case "metric": id = info.widgetConfigurationIntent(of: SelectMetricIntent.self)?.content?.id
   case "chart": id = info.widgetConfigurationIntent(of: SelectChartIntent.self)?.content?.id
   case "buttonGrid": id = info.widgetConfigurationIntent(of: SelectGridIntent.self)?.content?.id
   default: return nil
   }
   var item = ["kind": info.kind, "family": String(describing: info.family)]
   if let id, id != "__default__" { item["widgetId"] = id }
   return item
  }
 }
}
