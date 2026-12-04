-- PoB 2 Data & ModParser Lookup Table Dumper
-- Intended to run inside the pinned oracle LuaJIT container at /pob2/src:
--   luajit dump-data.lua --out /workspace/oracle/dumps
--
-- Loads PoB 2's src/Data/* tables and ModParser lookup structures at commit
-- bb52d6b368307457eb9c54bb13f1829993d390b1 and serializes them deterministically
-- to JSON for consumption by scripts/extract-data.ts and scripts/extract-items.ts.

package.path = "./?.lua;./?/init.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path

local POB2_COMMIT = "bb52d6b368307457eb9c54bb13f1829993d390b1"

local origLoadfile = loadfile
_G.loadfile = function(filename, mode, env)
	if type(filename) ~= "string" then
		return origLoadfile(filename)
	end
	local f, openErr = io.open(filename, "rb")
	if not f then
		return nil, openErr
	end
	local content = f:read("*a")
	f:close()
	if content:sub(1, 3) == "\27LJ" or content:sub(1, 4) == "\27Lua" then
		if env ~= nil then
			return origLoadfile(filename, mode, env)
		elseif mode ~= nil then
			return origLoadfile(filename, mode)
		end
		return origLoadfile(filename)
	end
	if content:sub(1, 3) == "\239\187\191" then
		content = content:sub(4)
	end
	if content:sub(1, 1) == "#" then
		content = "--" .. content
	end
	local fn, loadErr = loadstring(content, "@" .. filename)
	if not fn then
		return nil, loadErr
	end
	if env ~= nil then
		setfenv(fn, env)
	end
	return fn
end

_G.dofile = function(filename)
	local fn, err = _G.loadfile(filename)
	if not fn then
		error(err, 2)
	end
	return fn()
end

if not pcall(require, "lua-utf8") then
	package.preload["lua-utf8"] = function()
		return {
			len = string.len,
			sub = string.sub,
			lower = string.lower,
			upper = string.upper,
			find = string.find,
			match = string.match,
			gmatch = string.gmatch,
			gsub = string.gsub,
			byte = string.byte,
			char = string.char,
			reverse = string.reverse,
		}
	end
end

if not pcall(require, "lcurl.safe") then
	package.preload["lcurl.safe"] = function()
		return {}
	end
end

local okJson, cjson = pcall(require, "cjson")

local function parseArgs()
	local outDir = os.getenv("DUMP_OUT_DIR")
	local i = 1
	while arg and i <= #arg do
		if arg[i] == "--out" and arg[i + 1] then
			outDir = arg[i + 1]
			i = i + 1
		end
		i = i + 1
	end
	if not outDir or outDir == "" then
		local f = io.open("/workspace/package.json", "r")
		if f then
			f:close()
			outDir = "/workspace/oracle/dumps"
		else
			outDir = "/pob2/dumps"
		end
	end
	return { outDir = outDir }
end

local function ensureDir(dir)
	os.execute(string.format('mkdir -p "%s"', dir:gsub('"', '\\"')))
end

-- Minimal globals needed by PoB 2 Data/* and ModParser.lua outside GUI mode
_G.GetVirtualScreenSize = _G.GetVirtualScreenSize or function() return 1920, 1080 end
_G.ConPrintf = _G.ConPrintf or function(...) end
_G.ConPrintTable = _G.ConPrintTable or function(...) end
_G.StripEscapes = _G.StripEscapes or function(s) return tostring(s or ""):gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", "") end
_G.GetTime = _G.GetTime or function() return 0 end
_G.isValueInArray = _G.isValueInArray or function(t, val)
	for i, v in ipairs(t) do
		if v == val then return i end
	end
	return nil
end
_G.isValueInTable = _G.isValueInTable or function(t, val)
	for k, v in pairs(t) do
		if v == val then return k end
	end
	return nil
end
_G.copyTable = _G.copyTable or function(tbl, noRecurse)
	local out = {}
	for k, v in pairs(tbl) do
		out[k] = (not noRecurse and type(v) == "table") and _G.copyTable(v, false) or v
	end
	return out
end
_G.LoadModule = _G.LoadModule or function(fileName, ...)
	local path = fileName:match("%.lua$") and fileName or (fileName .. ".lua")
	local fn, err = loadfile(path)
	if not fn then
		error("LoadModule failed for " .. path .. ": " .. tostring(err))
	end
	return fn(...)
end
_G.PLoadModule = _G.PLoadModule or function(fileName, ...)
	local path = fileName:match("%.lua$") and fileName or (fileName .. ".lua")
	local fn, err = loadfile(path)
	if not fn then
		return err
	end
	local ok, res = pcall(fn, ...)
	if not ok then
		return res
	end
	return nil, res
end

-- Load core Global constants + Common helpers if available
pcall(LoadModule, "Modules/Common")
pcall(LoadModule, "Data/Global")

local function loadOptionalModule(name)
	local ok, res = pcall(LoadModule, name)
	if not ok then
		io.stderr:write(string.format("[dump-data] Warning: failed to load %s: %s\n", name, tostring(res)))
		return nil, tostring(res)
	end
	return res, nil
end

-- Convert arbitrary Lua values (mixed tables, functions, cycles) into JSON-safe structures
local function sanitizeForJson(val, seen)
	seen = seen or {}
	local t = type(val)
	if t == "nil" or t == "boolean" or t == "string" then
		return val
	elseif t == "number" then
		if val ~= val or val == math.huge or val == -math.huge then
			return nil
		end
		return val
	elseif t == "function" then
		return "<function>"
	elseif t ~= "table" then
		return tostring(val)
	end

	if seen[val] then
		return "<cycle>"
	end
	seen[val] = true

	-- Detect pure 1-based array
	local n = #val
	local totalKeys = 0
	local allArrayKeys = true
	for k in pairs(val) do
		totalKeys = totalKeys + 1
		if type(k) ~= "number" or k < 1 or k > n or k ~= math.floor(k) then
			allArrayKeys = false
		end
	end

	local out = {}
	if allArrayKeys and totalKeys == n and n > 0 then
		for i = 1, n do
			out[i] = sanitizeForJson(val[i], seen)
		end
	else
		for k, v in pairs(val) do
			local sanitized = sanitizeForJson(v, seen)
			if sanitized ~= nil then
				out[tostring(k)] = sanitized
			end
		end
	end

	seen[val] = nil
	return out
end

-- Deterministic JSON encoder (used as fallback or for sorted top-level dumps)
local function escapeJsonStr(s)
	s = tostring(s)
	s = s:gsub("\\", "\\\\"):gsub('"', '\\"'):gsub("\n", "\\n"):gsub("\r", "\\r"):gsub("\t", "\\t")
	return '"' .. s .. '"'
end

local function encodeJsonSorted(val)
	local t = type(val)
	if t == "nil" then
		return "null"
	elseif t == "boolean" then
		return val and "true" or "false"
	elseif t == "number" then
		return tostring(val)
	elseif t == "string" then
		return escapeJsonStr(val)
	elseif t == "table" then
		local n = #val
		local totalKeys = 0
		local isArray = true
		for k in pairs(val) do
			totalKeys = totalKeys + 1
			if type(k) ~= "number" or k < 1 or k > n or k ~= math.floor(k) then
				isArray = false
			end
		end
		if isArray and totalKeys == n then
			local parts = {}
			for i = 1, n do
				parts[i] = encodeJsonSorted(val[i])
			end
			return "[" .. table.concat(parts, ",") .. "]"
		else
			local keys = {}
			for k in pairs(val) do
				keys[#keys + 1] = tostring(k)
			end
			table.sort(keys)
			local parts = {}
			for _, k in ipairs(keys) do
				parts[#parts + 1] = escapeJsonStr(k) .. ":" .. encodeJsonSorted(val[k])
			end
			return "{" .. table.concat(parts, ",") .. "}"
		end
	end
	return "null"
end

local function writeJsonFile(outDir, fileName, payload)
	local sanitized = sanitizeForJson(payload)
	local text
	if okJson and cjson then
		if cjson.encode_empty_table_as_object then
			cjson.encode_empty_table_as_object(true)
		end
		text = cjson.encode(sanitized)
	else
		text = encodeJsonSorted(sanitized)
	end
	local path = outDir .. "/" .. fileName
	local f, err = io.open(path, "w")
	if not f then
		io.stderr:write(string.format("[dump-data] Error writing %s: %s\n", path, tostring(err)))
		os.exit(1)
	end
	f:write(text)
	f:write("\n")
	f:close()
	io.stderr:write(string.format("[dump-data] Wrote %s (%d bytes)\n", path, #text))
	return #text
end

-- Extract plain lookup tables from ModParser.lua via an isolated environment
local function extractModParserTables()
	local fn, loadErr = loadfile("Modules/ModParser.lua")
	if not fn then
		return { error = tostring(loadErr) }
	end

	local env = setmetatable({}, { __index = _G })
	setfenv(fn, env)
	local ok, parseModFn = pcall(fn)
	if not ok then
		return { error = tostring(parseModFn) }
	end

	local tables = {}
	for k, v in pairs(env) do
		if type(v) == "table" and k ~= "_G" then
			tables[k] = v
		end
	end

	-- Also capture upvalues of the returned parser function (where local lookup maps live in LuaJIT)
	if type(parseModFn) == "function" and debug and debug.getupvalue then
		local upvalues = {}
		local idx = 1
		while true do
			local name, val = debug.getupvalue(parseModFn, idx)
			if not name then
				break
			end
			if type(val) == "table" then
				upvalues[name] = val
			end
			idx = idx + 1
		end
		if next(upvalues) ~= nil then
			tables._upvalues = upvalues
		end
	end

	return tables
end

local function listLuaFiles(dir)
	local files = {}
	local p = io.popen(string.format('ls -1 "%s"/*.lua 2>/dev/null', dir))
	if p then
		for line in p:lines() do
			files[#files + 1] = line
		end
		p:close()
	end
	table.sort(files)
	return files
end

local function main()
	local opts = parseArgs()
	ensureDir(opts.outDir)

	local summary = {
		pob2Commit = POB2_COMMIT,
		generatedAt = os.date("!%Y-%m-%dT%H:%M:%SZ"),
		files = {},
		warnings = {},
	}

	-- 1. Data/Misc.lua
	local miscData = {}
	local _, miscErr = loadOptionalModule("Data/Misc")
	if miscErr then summary.warnings[#summary.warnings + 1] = "Data/Misc: " .. miscErr end
	if type(data) == "table" then
		miscData = data
	end
	summary.files["misc.json"] = writeJsonFile(opts.outDir, "misc.json", miscData)

	-- 2. Data/SkillStatMap.lua
	local skillStatMap, ssmErr = loadOptionalModule("Data/SkillStatMap")
	if ssmErr then summary.warnings[#summary.warnings + 1] = "Data/SkillStatMap: " .. ssmErr end
	summary.files["skill_stat_map.json"] = writeJsonFile(opts.outDir, "skill_stat_map.json", skillStatMap or {})

	-- 3. Data/Gems.lua
	local gems, gemsErr = loadOptionalModule("Data/Gems")
	if gemsErr then summary.warnings[#summary.warnings + 1] = "Data/Gems: " .. gemsErr end
	summary.files["gems.json"] = writeJsonFile(opts.outDir, "gems.json", gems or {})

	-- 4. Data/Skills/*.lua
	local skills = {}
	for _, filePath in ipairs(listLuaFiles("Data/Skills")) do
		local fn, err = loadfile(filePath)
		if fn then
			local ok, res = pcall(fn, skills)
			if ok and type(res) == "table" and res ~= skills then
				for k, v in pairs(res) do
					skills[k] = v
				end
			elseif not ok then
				summary.warnings[#summary.warnings + 1] = filePath .. ": " .. tostring(res)
			end
		else
			summary.warnings[#summary.warnings + 1] = filePath .. ": " .. tostring(err)
		end
	end
	summary.files["skills.json"] = writeJsonFile(opts.outDir, "skills.json", skills)

	-- 5. Data/Bases/*.lua
	local itemBases = {}
	for _, filePath in ipairs(listLuaFiles("Data/Bases")) do
		local fn, err = loadfile(filePath)
		if fn then
			local env = setmetatable({ itemBases = itemBases }, { __index = _G })
			setfenv(fn, env)
			local ok, res = pcall(fn)
			if not ok then
				summary.warnings[#summary.warnings + 1] = filePath .. ": " .. tostring(res)
			end
		else
			summary.warnings[#summary.warnings + 1] = filePath .. ": " .. tostring(err)
		end
	end
	summary.files["bases.json"] = writeJsonFile(opts.outDir, "bases.json", itemBases)

	-- 6. Data/ModRunes.lua, Data/ModItem.lua, Data/ModJewel.lua
	local runes, runesErr = loadOptionalModule("Data/ModRunes")
	if runesErr then summary.warnings[#summary.warnings + 1] = "Data/ModRunes: " .. runesErr end
	summary.files["runes.json"] = writeJsonFile(opts.outDir, "runes.json", runes or {})

	local modItem, modItemErr = loadOptionalModule("Data/ModItem")
	if modItemErr then summary.warnings[#summary.warnings + 1] = "Data/ModItem: " .. modItemErr end
	summary.files["mod_item.json"] = writeJsonFile(opts.outDir, "mod_item.json", modItem or {})

	local modJewel, modJewelErr = loadOptionalModule("Data/ModJewel")
	if modJewelErr then summary.warnings[#summary.warnings + 1] = "Data/ModJewel: " .. modJewelErr end
	summary.files["mod_jewel.json"] = writeJsonFile(opts.outDir, "mod_jewel.json", modJewel or {})

	-- 7. Modules/ModParser.lua lookup tables
	local modParserTables = extractModParserTables()
	if modParserTables.error then
		summary.warnings[#summary.warnings + 1] = "Modules/ModParser: " .. tostring(modParserTables.error)
	end
	summary.files["mod_parser_tables.json"] = writeJsonFile(opts.outDir, "mod_parser_tables.json", modParserTables)

	-- 8. Dump manifest
	writeJsonFile(opts.outDir, "manifest.json", summary)
end

main()
