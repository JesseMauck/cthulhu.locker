-- Sample contract files for the Cthulhu's Locker prototype (notional; not real contracts, offerors or prices).
-- Run after seed.sql. Safe to run again: it resets these 8 contracts and leaves any others alone.
-- Open milestones and due dates are set relative to the day it runs, as in the app's signed-out demo.
-- `data` keys: sub (subsystem), origin, parts, rfp, bids, award, ms (milestones), cpars (ratings), spent, impact, ev (event log).
insert into public.contracts (id, system_id, title, stage, vehicle, estimate, data) values
('CA-27-003', 'WELV', 'AWE 3 interlock and controller repair', 4, 'Firm-fixed-price repair, competitive', 240000,
'{
  "sub": "Elevator 3 door interlocks",
  "origin": "Associate request from T-2101",
  "parts": ["WE-INT-07","WE-MC-3"],
  "rfp": {"due":"2026-12-16","sow":"Replace door interlock proximity switches at all landings of elevator 3, replace the hoist motor controller card, and complete interlock functional testing and certification.","crit":"Best value: technical approach, schedule, past performance, then price"},
  "bids": [
    {"n":"Abyssal Lift and Hoist","p":228400,"t":"Outstanding","pp":"Substantial","d":21},
    {"n":"Kingsport Marine Controls","p":209900,"t":"Good","pp":"Satisfactory","d":30},
    {"n":"Saltmarsh Electro-Mechanical","p":196500,"t":"Acceptable","pp":"Limited","d":42}
  ],
  "award": null,
  "ms": [],
  "cpars": null,
  "impact": null,
  "ev": [
    {"d":"2026-12-14","s":"gov","w":"Cthulhu SI-Powered Assist","x":"Guided diagnosis on AWE 3 produced a maintenance request. Parts not on ship or in Norfolk stock."},
    {"d":"2026-12-14","s":"gov","w":"Work centre supervisor","x":"Validated request. Beyond ship''s force capacity; routed to regional maintenance center."},
    {"d":"2026-12-15","s":"gov","w":"Contracting office","x":"Market research: 3 capable sources on the repair vehicle."},
    {"d":"2026-12-15","s":"gov","w":"Contracting officer","x":"RFP released with a 24-hour response window (urgent, mission impact)."},
    {"d":"2026-12-16","s":"ktr","w":"3 offerors","x":"Proposals received."},
    {"d":"2026-12-17","s":"gov","w":"Source selection team","x":"Evaluation under way."}
  ]
}'::jsonb),
('CA-27-005', 'DDG-GT', 'Gas turbine 1B fuel nozzles and hot section inspection', 2, 'Task order on turbine support IDIQ', 310000,
('{
  "sub": "Fuel nozzles, GT 1B",
  "origin": "Predictive recommendation from GT1B-EGT telemetry",
  "parts": ["GT-NOZ-16"],
  "rfp": {"due":"' || to_char(current_date + 5, 'YYYY-MM-DD') || '","sow":"Supply 16 fuel nozzles, perform a hot section borescope on GT 1B during the next replenishment stop, and replace nozzles if spread exceeds limits.","crit":"Best value: schedule weighted highest (ship deployed)"},
  "bids": [],
  "award": null,
  "ms": [],
  "cpars": null,
  "impact": null,
  "ev": [
    {"d":"2026-12-09","s":"gov","w":"Cthulhu''s Locker","x":"Predicted GT 1B exhaust temperature reaches warning in about 6 days; nozzle fouling likely."},
    {"d":"2026-12-10","s":"gov","w":"Chief engineer, DDG-X","x":"Validated request; ship holds 4 of 16 nozzles, homeport none."},
    {"d":"2026-12-12","s":"gov","w":"Contracting office","x":"Market research: 2 IDIQ holders with turbine depot capability."},
    {"d":"' || to_char(current_date, 'YYYY-MM-DD') || '","s":"gov","w":"Contracting officer","x":"Task order RFP released to IDIQ holders."}
  ]
}')::jsonb),
('CA-27-006', 'FFG-DG', 'Diesel generator 3 lube oil pump replacement', 1, 'Firm-fixed-price, small business set-aside', 85000,
('{
  "sub": "Diesel generator 3 lube oil",
  "origin": "Predictive recommendation from DG3-LOP telemetry",
  "parts": ["DG-LOP-3"],
  "rfp": {"due":"' || to_char(current_date + 14, 'YYYY-MM-DD') || '","sow":"Supply and install a lube oil pump assembly on diesel generator 3 at the next port visit and run a load test.","crit":"Lowest price, technically acceptable"},
  "bids": [],
  "award": null,
  "ms": [],
  "cpars": null,
  "impact": null,
  "ev": [
    {"d":"2026-12-13","s":"gov","w":"Cthulhu''s Locker","x":"Predicted DG 3 lube oil pressure reaches warning in about 6 days; pump wear suspected."},
    {"d":"2026-12-14","s":"gov","w":"Engineering officer, FFG-X","x":"Validated request. No pump in ship or homeport stock."}
  ]
}')::jsonb),
('CA-26-140', 'VCHT', 'VCHT acid flush and descaling, CVN-78', 6, 'Firm-fixed-price service order', 400000,
('{
  "sub": "Zone 4 collection piping",
  "origin": "Condition-based recommendation from VCHT telemetry",
  "parts": ["VC-ACID"],
  "rfp": {"due":"2026-11-20","sow":"Chemically descale the vacuum collection piping in zones 1 to 9, verify flow, and dispose of effluent.","crit":"Lowest price, technically acceptable"},
  "bids": [
    {"n":"Tidewater Fluid Systems","p":398000,"t":"Acceptable","pp":"Substantial","d":14},
    {"n":"Brinewater Pumps and Sensors","p":412500,"t":"Acceptable","pp":"Satisfactory","d":18}
  ],
  "award": {"n":"Tidewater Fluid Systems","p":398000,"d":"2026-11-28"},
  "ms": [
    {"n":"Zones 1 to 3 descaled","due":"2026-12-08","done":"2026-12-08"},
    {"n":"Zones 4 to 6 descaled","due":"' || to_char(current_date + 3, 'YYYY-MM-DD') || '","done":null},
    {"n":"Zones 7 to 9 descaled","due":"' || to_char(current_date + 9, 'YYYY-MM-DD') || '","done":null},
    {"n":"Flow verification report","due":"' || to_char(current_date + 12, 'YYYY-MM-DD') || '","done":null}
  ],
  "cpars": {"q":"Very good","s":"Satisfactory","c":"Very good","m":"Satisfactory"},
  "spent": 132000,
  "impact": null,
  "ev": [
    {"d":"2026-11-10","s":"gov","w":"Cthulhu''s Locker","x":"Zone vacuum trends predicted multi-zone outages; acid flush requested."},
    {"d":"2026-11-12","s":"gov","w":"Contracting officer","x":"RFP released for a full-ship acid flush."},
    {"d":"2026-11-20","s":"ktr","w":"2 offerors","x":"Proposals received."},
    {"d":"2026-11-28","s":"gov","w":"Contracting officer","x":"Awarded to Tidewater Fluid Systems at $398,000."},
    {"d":"2026-12-08","s":"ktr","w":"Tidewater Fluid Systems","x":"Zones 1 to 3 descaled on schedule."}
  ]
}')::jsonb),
('CA-26-131', 'HAB', 'Main laundry and berthing fire restoration', 6, 'Concurrent availability, firm-fixed-price', 6800000,
('{
  "sub": "Main laundry",
  "origin": "Damage assessment after the March 2026 fire",
  "parts": [],
  "rfp": {"due":"2026-06-10","sow":"Restore the main laundry and fire-damaged berthing, including ventilation, electrical and fire protection.","crit":"Best value"},
  "bids": [
    {"n":"Saltmarsh Fabrication","p":6450000,"t":"Good","pp":"Satisfactory","d":150},
    {"n":"Deep Current Engineering","p":6920000,"t":"Outstanding","pp":"Substantial","d":140}
  ],
  "award": {"n":"Deep Current Engineering","p":6920000,"d":"2026-07-01"},
  "ms": [
    {"n":"Rip-out and survey","due":"2026-08-15","done":"2026-08-12"},
    {"n":"Ventilation and electrical","due":"2026-10-30","done":"2026-11-06"},
    {"n":"Laundry equipment installed","due":"' || to_char(current_date + 14, 'YYYY-MM-DD') || '","done":null},
    {"n":"Berthing habitability certification","due":"' || to_char(current_date + 35, 'YYYY-MM-DD') || '","done":null}
  ],
  "cpars": {"q":"Very good","s":"Satisfactory","c":"Very good","m":"Very good"},
  "spent": 4150000,
  "impact": null,
  "ev": [
    {"d":"2026-04-02","s":"gov","w":"Ship''s force and NAVSEA","x":"Damage assessment after the laundry fire validated the requirement."},
    {"d":"2026-05-20","s":"gov","w":"Contracting officer","x":"RFP released for the concurrent availability."},
    {"d":"2026-06-10","s":"ktr","w":"2 offerors","x":"Proposals received."},
    {"d":"2026-07-01","s":"gov","w":"Contracting officer","x":"Awarded to Deep Current Engineering."},
    {"d":"2026-11-06","s":"ktr","w":"Deep Current Engineering","x":"Ventilation and electrical complete, 7 days late (parts backorder)."}
  ]
}')::jsonb),
('CA-27-012', 'DECK', 'F-35C jet blast heat shielding and deck structural mods', 0, 'Planned for a future availability', 18500000,
'{
  "sub": "Jet blast heat shielding",
  "origin": "Modernization requirement, F-35C integration gap",
  "parts": ["DK-JBD-H"],
  "rfp": {"due":"2027-06-01","sow":"Install jet blast heat shielding and flight-deck structural modifications to support routine F-35C operations.","crit":"Best value"},
  "bids": [],
  "award": null,
  "ms": [],
  "cpars": null,
  "impact": null,
  "ev": [
    {"d":"2026-08-20","s":"gov","w":"NNSY planning","x":"Requirement validated; deferred beyond this PIA because of labor and dry dock limits."}
  ]
}'::jsonb),
('CA-26-118', 'FUEL', 'JP-5 filter/separator elements, delivery order', 6, 'Delivery order on existing IDIQ', 190000,
('{
  "sub": "Filter/separators",
  "origin": "Condition-based recommendation, filter/separator fleet trend",
  "parts": ["FS-ELM-22"],
  "rfp": {"due":"2026-10-20","sow":"Deliver 600 coalescer elements in 4 lots to homeport supply and the ship.","crit":"Lowest price, technically acceptable"},
  "bids": [
    {"n":"Tidewater Fluid Systems","p":186400,"t":"Acceptable","pp":"Substantial","d":30},
    {"n":"Deep Current Engineering","p":193800,"t":"Acceptable","pp":"Satisfactory","d":35}
  ],
  "award": {"n":"Tidewater Fluid Systems","p":186400,"d":"2026-10-28"},
  "ms": [
    {"n":"Lot 1 delivered to homeport","due":"2026-11-15","done":"2026-11-13"},
    {"n":"Lot 2 delivered to homeport","due":"2026-12-01","done":"2026-12-04"},
    {"n":"Lot 3 delivered to ship","due":"' || to_char(current_date + 4, 'YYYY-MM-DD') || '","done":null},
    {"n":"Lot 4 and quality certificates","due":"' || to_char(current_date + 20, 'YYYY-MM-DD') || '","done":null}
  ],
  "cpars": {"q":"Very good","s":"Satisfactory","c":"Exceptional","m":"Very good"},
  "spent": 93200,
  "impact": null,
  "ev": [
    {"d":"2026-10-02","s":"gov","w":"Cthulhu''s Locker","x":"Fleet-wide differential pressure trend predicted element shortage in 60 days."},
    {"d":"2026-10-06","s":"gov","w":"Contracting officer","x":"Delivery order solicitation issued to IDIQ holders."},
    {"d":"2026-10-20","s":"ktr","w":"2 IDIQ holders","x":"Quotes received."},
    {"d":"2026-10-28","s":"gov","w":"Contracting officer","x":"Order awarded to Tidewater Fluid Systems, $186,400."},
    {"d":"2026-11-13","s":"ktr","w":"Tidewater Fluid Systems","x":"Lot 1 delivered, 2 days early."},
    {"d":"2026-12-04","s":"ktr","w":"Tidewater Fluid Systems","x":"Lot 2 delivered, 3 days late (carrier delay)."},
    {"d":"2026-12-05","s":"gov","w":"Contracting officer''s representative","x":"Logged schedule slip; no mission impact because homeport stock covered it."}
  ]
}')::jsonb),
('CA-26-090', 'ARR', 'Arresting gear sheave overhaul', 7, 'Firm-fixed-price repair', 410000,
'{
  "sub": "Cable sheaves",
  "origin": "Predictive recommendation, sheave bearing vibration",
  "parts": [],
  "rfp": {"due":"2026-07-30","sow":"Overhaul 8 cable sheaves during the in-port period.","crit":"Best value"},
  "bids": [
    {"n":"Reefline Recovery Systems","p":388000,"t":"Outstanding","pp":"Substantial","d":28},
    {"n":"Saltmarsh Electro-Mechanical","p":362000,"t":"Good","pp":"Satisfactory","d":35}
  ],
  "award": {"n":"Reefline Recovery Systems","p":388000,"d":"2026-08-06"},
  "ms": [
    {"n":"Kickoff","due":"2026-08-12","done":"2026-08-12"},
    {"n":"Sheaves removed","due":"2026-08-26","done":"2026-08-25"},
    {"n":"Overhaul and reinstall","due":"2026-09-20","done":"2026-09-18"},
    {"n":"Test and certification","due":"2026-09-30","done":"2026-09-29"}
  ],
  "cpars": {"q":"Exceptional","s":"Very good","c":"Very good","m":"Exceptional"},
  "spent": 388000,
  "impact": {"before":61,"after":86,"mb":61,"ma":84},
  "ev": [
    {"d":"2026-07-08","s":"gov","w":"Cthulhu''s Locker","x":"Predicted sheave bearing failure inside 400 traps."},
    {"d":"2026-07-16","s":"gov","w":"Contracting officer","x":"RFP released."},
    {"d":"2026-07-30","s":"ktr","w":"2 offerors","x":"Proposals received."},
    {"d":"2026-08-06","s":"gov","w":"Contracting officer","x":"Awarded to Reefline Recovery Systems."},
    {"d":"2026-09-29","s":"ktr","w":"Reefline Recovery Systems","x":"Certification complete, 1 day early."},
    {"d":"2026-10-03","s":"gov","w":"Contracting officer","x":"Closed out. Sheaves at 86% health; recovery readiness up 23 points."}
  ]
}'::jsonb)
on conflict (id) do update set
  system_id = excluded.system_id, title = excluded.title, stage = excluded.stage,
  vehicle = excluded.vehicle, estimate = excluded.estimate, data = excluded.data;
