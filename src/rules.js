// What each check means and how to fix it. Names and severities follow "IMDF Validations 1.0.3" (docs.ogc.org/cs/20-094/Validations)
// except those with own: true, which are extra checks of this tool.
const V = 'violation', W = 'warning', I = 'info'
const r = (severity, title, fix, own) => ({ severity, title, fix, ...(own ? { own: true } : {}) })

export const RULES = {
  // Archive
  FileMustBeValidJSON: r(V, 'The file is not valid JSON', 'Export the file again. A missing comma or a cut-off download is the usual cause.', true),
  FilesInsideFolder: r(W, 'The files are inside a folder of the archive', 'Zip the files themselves, not the folder that holds them.', true),
  ManifestFileMustBePresent: r(V, 'manifest.json is missing', 'Add manifest.json with version, created and language.'),
  ManifestVersionMustBeValid: r(V, 'The manifest version is not valid', 'Set "version" to "1.0.0".'),
  ManifestFieldMissing: r(V, 'The manifest lacks a required field', 'Add "created" (date and time) and "language" (for example "en").', true),
  RequiredFileMissing: r(V, 'A required file is missing', 'Every archive needs address.geojson and venue.geojson with at least one feature.', true),
  IndoorFileMissing: r(W, 'A file most indoor maps need is missing', 'The standard allows it, but without buildings, levels, units, openings or anchors there is little to show or route on.', true),
  FileMustContainFeatureCollection: r(V, 'The file is not a GeoJSON FeatureCollection', 'Wrap the features as {"type": "FeatureCollection", "features": [...]}.'),
  VenueCountMustBeExactlyOne: r(V, 'There must be exactly one venue', 'Keep a single feature in venue.geojson.'),
  // Features
  FeatureMustHaveId: r(V, 'A feature has no id', 'Give each feature a top-level "id" with a version 4 UUID.'),
  FeatureIdMustBeUnique: r(V, 'An id is used more than once', 'Ids are unique across the whole archive. Generate a new one for the copy.'),
  InvalidFeatureID: r(V, 'An id is not a version 4 UUID', 'Replace it with a version 4 UUID and update every reference to it.'),
  FeatureMustHaveFeatureType: r(V, 'A feature has no feature_type', 'Add a top-level "feature_type", such as "unit".'),
  FeatureTypeDoesNotMatchFile: r(V, 'The feature_type does not match the file', 'Move the feature to its own file or correct feature_type.', true),
  // Geometry
  WrongGeometryType: r(V, 'The geometry type is wrong for this feature', 'Areas are Polygon or MultiPolygon, openings LineString, anchors and amenities Point. Buildings, occupants and addresses have null geometry.', true),
  CoordinatesOutOfRange: r(V, 'Coordinates are not longitude and latitude', 'Export in WGS 84 (EPSG:4326), longitude first.', true),
  FileMustBeValidGeoJSON: r(V, 'A polygon is not valid', 'Close the ring, remove repeated corners and fix the place where the outline crosses itself.'),
  PolygonWinding: r(W, 'A polygon is drawn in the wrong direction', 'Outer rings go counterclockwise and holes clockwise (RFC 7946). Most map tools can rewind them on export.', true),
  DisplayPointMustBePointGeometry: r(V, 'A display_point is not a Point', 'Write it as a GeoJSON Point.'),
  GeometryMustContainDisplayPoint: r(W, 'A display_point is outside its own shape', 'Move the label point inside the shape.'),
  VenueHasNoDisplayPoint: r(W, 'The venue has no display_point', 'Add a Point inside the venue.'),
  // Properties
  CategoryMustBeValid: r(V, 'A category is missing or not in the standard', 'Pick a value from the IMDF category list. Invented names such as "shop" or "toilet" are rejected.'),
  LevelMustHaveOrdinal: r(V, 'A level has no valid ordinal', 'Use a whole number: 0 for the ground floor, 1 above, -1 below.'),
  MustHaveName: r(V, 'A name is missing', 'Venue, level and occupant need "name" with text by language. Levels also need "short_name".'),
  LabelMustNotBeBlank: r(V, 'A name is empty or is not text by language', 'Write names as {"en": "Main hall"}, or null where the name is optional.'),
  AddressIncomplete: r(V, 'An address lacks a required field', 'Fill in address, locality and country.', true),
  InvalidCountryCode: r(V, 'A country code is not valid', 'Use the two-letter ISO 3166-1 code, such as "FI".'),
  InvalidIsoProvinceCode: r(V, 'A province code is not valid', 'Use the full ISO 3166-2 code with the country, such as "IT-BZ".'),
  // References
  MissingReference: r(V, 'A required reference is missing', 'Units, openings, sections, kiosks, fixtures and details need level_id. Anchors need unit_id, occupants anchor_id, amenities unit_ids, footprints building_ids and the venue address_id.', true),
  ReferencedFeatureIDMustBeResolvable: r(V, 'A reference points to a feature that does not exist', 'Correct the id, or restore the feature that was deleted.'),
  BuildingHasNoLevel: r(V, 'A building has no level', 'Add its id to building_ids of at least one level.'),
  LevelMustBeReferencedByUnit: r(V, 'A level has no units', 'Draw the units of that floor or remove the level.'),
  AddressMustBeReferenced: r(V, 'An address is not used by any feature', 'Reference it with address_id or remove it.'),
  CorrelationIdMustBeMatched: r(V, 'A correlation_id has no pair', 'At least two features share it. Otherwise set it to null.'),
  LevelIDsMustBeDissimilarForCorrelationID: r(V, 'Linked occupants are on the same level', 'correlation_id links one business across floors, not two on the same floor.'),
  SimilarOccupantsShouldNotRefSameAnchor: r(W, 'Two occupants with the same name share an anchor', 'Remove the duplicate.'),
  LevelOrdinalsForBuildingAreNotSequential: r(W, 'A building skips a floor number', 'Ordinals go one by one, with no gaps.'),
  BuildingLevelOrdinalZeroShouldBePresent: r(W, 'A building has no ground floor', 'One of its levels should have ordinal 0.'),
  LevelShouldBeReferencedByOpening: r(W, 'A level has no openings', 'Add the doors and passages of that floor.'),
  // Position
  MustBeCoveredByReferencedLevel: r(V, 'A shape sticks out of its level', 'Trim the shape to the level, or extend the level outline.'),
  VenueMustCoverAllChildFeatures: r(V, 'A feature is outside the venue', 'Extend the venue outline or move the feature.'),
  AnchorMustBeCoveredByReferencedUnit: r(V, 'An anchor is outside its unit', 'Move the anchor inside the unit it references.'),
  AmenityShouldBeCoveredByReferencedUnit: r(W, 'An amenity is outside its unit', 'Move it inside the unit, or correct unit_ids.'),
  AnchorShouldNotEqualAnchor: r(W, 'Two anchors are in the same place', 'Share one anchor or separate them.'),
  UnitsMustNotOverlap: r(W, 'Two units overlap', 'Trim one of them. A corridor drawn under the rooms is the usual cause.'),
  OpeningMustBeCoveredByUnitBoundary: r(W, 'An opening is not on the edge of a unit', 'Snap both ends of the opening to the wall line of the unit. Routes may not go through it otherwise.'),
}
