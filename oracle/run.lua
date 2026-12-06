-- Headless PoB 2 Oracle Runner
-- Ported from src/HeadlessWrapper.lua @ bb52d6b368307457eb9c54bb13f1829993d390b1
--
-- Usage:
--   Single build (prints JSON to stdout, or writes --out <file.json>):
--     luajit run.lua /path/to/build.xml
--     luajit run.lua /path/to/build-code.txt --out golden.json
--     BUILD_XML=/path/to/build.xml luajit run.lua
--
--   Corpus manifest mode (default when invoked with `--corpus` or no arguments):
--     luajit run.lua --corpus /workspace/oracle/corpus/ladder.json --out-dir /workspace/oracle/golden

package.path = "./?.lua;./?/init.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path

local POB2_COMMIT = "bb52d6b368307457eb9c54bb13f1829993d390b1"

-- Modern LuaJIT v2.1 rejects PoB 2's leading `#@ SimpleGraphic` directives inside loadfile()/dofile().
-- Strip UTF-8 BOM and comment out any leading `#...` line (preserving line numbers) before compiling.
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

-- Provide minimal UTF-8 and curl stubs if native C modules are not installed in the container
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
local okZlib, zlib = pcall(require, "zlib")

local function fileExists(path)
	local f = io.open(path, "r")
	if f then
		f:close()
		return true
	end
	return false
end

local function readFile(path)
	local f, err = io.open(path, "r")
	if not f then
		return nil, err
	end
	local content = f:read("*a")
	f:close()
	return content
end

local function writeFile(path, content)
	local f, err = io.open(path, "w")
	if not f then
		return false, err
	end
	f:write(content)
	f:close()
	return true
end

local function ensureDir(dir)
	if dir and dir ~= "" then
		os.execute(string.format('mkdir -p "%s"', dir:gsub('"', '\\"')))
	end
end

local function decodeBase64Url(input)
	local clean = input:gsub("%s+", ""):gsub("-", "+"):gsub("_", "/")
	local rem = #clean % 4
	if rem == 2 then
		clean = clean .. "=="
	elseif rem == 3 then
		clean = clean .. "="
	end

	local b64chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	local lookup = {}
	for i = 1, #b64chars do
		lookup[b64chars:sub(i, i)] = i - 1
	end

	local out = {}
	for i = 1, #clean, 4 do
		local c1 = lookup[clean:sub(i, i)]
		local c2 = lookup[clean:sub(i + 1, i + 1)]
		local c3 = lookup[clean:sub(i + 2, i + 2)]
		local c4 = lookup[clean:sub(i + 3, i + 3)]
		if not c1 or not c2 then
			break
		end
		local n = c1 * 262144 + c2 * 4096 + (c3 or 0) * 64 + (c4 or 0)
		local b1 = math.floor(n / 65536) % 256
		local b2 = math.floor(n / 256) % 256
		local b3 = n % 256
		out[#out + 1] = string.char(b1)
		if c3 then
			out[#out + 1] = string.char(b2)
		end
		if c4 then
			out[#out + 1] = string.char(b3)
		end
	end
	return table.concat(out)
end

local function decodePobCodeToXml(code)
	local compressed = decodeBase64Url(code)
	if type(Inflate) == "function" then
		local xml = Inflate(compressed)
		if xml and #xml > 0 then
			return xml
		end
	end
	if okZlib and zlib and zlib.inflate then
		local stream = zlib.inflate()
		local xml = stream(compressed)
		if xml and #xml > 0 then
			return xml
		end
	end
	error("Unable to inflate PoB 2 share code (neither PoB Inflate nor lua-zlib succeeded)")
end

local function num(val, fallback)
	if type(val) == "number" and val == val and val ~= math.huge and val ~= -math.huge then
		return val
	end
	return fallback or 0
end

local function escapeJsonString(str)
	local s = tostring(str or "")
	s = s:gsub("\\", "\\\\")
	s = s:gsub('"', '\\"')
	s = s:gsub("\n", "\\n")
	s = s:gsub("\r", "\\r")
	s = s:gsub("\t", "\\t")
	return '"' .. s .. '"'
end

local ORDERED_KEYS = {
	"pob2Commit",
	"rungId",
	"name",
	"averageHit",
	"castRate",
	"castTime",
	"critChance",
	"critEffect",
	"critMultiplier",
	"hitChance",
	"accuracy",
	"manaCost",
	"numberOfChains",
	"totalDps",
	"combinedDps",
	"igniteDps",
	"bleedDps",
	"poisonDps",
	"lightningMin",
	"lightningMax",
	"fireMin",
	"fireMax",
	"coldMin",
	"coldMax",
	"physicalMin",
	"physicalMax",
	"chaosMin",
	"chaosMax",
	"str",
	"dex",
	"int",
	"life",
	"mana",
	"energyShield",
	"spirit",
	"spiritReserved",
	"spiritUnreserved",
	"fireResist",
	"coldResist",
	"lightningResist",
	"chaosResist",
	"ehp",
	"armour",
	"evasion",
	"evadeChance",
	"blockChance",
	"enemyLightningResist",
	"maxHitPhysical",
	"maxHitFire",
	"maxHitCold",
	"maxHitLightning",
	"maxHitChaos",
	"activeSkillLevel",
	"activeSkillName",
	"activeSkillId",
	"deflectionRating",
	"deflectChance",
	"deflectEffect",
	"lifeRegen",
	"manaRegen",
	"energyShieldRegen",
	"movementSpeed",
	"stunThreshold",
	"ailmentThreshold",
	"fullDps",
	"minionTotalDps",
	"minionLife",
}

local function serializeSnapshot(snapshot)
	local jsonLines = { "{" }
	local presentKeys = {}
	for _, k in ipairs(ORDERED_KEYS) do
		if snapshot[k] ~= nil then
			presentKeys[#presentKeys + 1] = k
		end
	end
	for i, k in ipairs(presentKeys) do
		local v = snapshot[k]
		local serializedVal = (type(v) == "string") and escapeJsonString(v) or tostring(v)
		local comma = (i < #presentKeys) and "," or ""
		table.insert(jsonLines, string.format('  "%s": %s%s', k, serializedVal, comma))
	end
	table.insert(jsonLines, "}")
	return table.concat(jsonLines, "\n") .. "\n"
end

-- Silence HeadlessWrapper startup logs on stdout so stdout remains pure JSON
local realPrint = print
_G.print = function(...)
	local parts = {}
	for i = 1, select("#", ...) do
		parts[i] = tostring(select(i, ...))
	end
	io.stderr:write(table.concat(parts, "\t") .. "\n")
end

local cliArgs = {}
if arg then
	for i = 1, #arg do
		cliArgs[i] = arg[i]
	end
end
arg = {}
dofile("HeadlessWrapper.lua")
arg = cliArgs

io.stderr:write(string.format(
	"[oracle] HeadlessWrapper loaded (liveTargetVersion=%s, latestTreeVersion=%s)\n",
	tostring(liveTargetVersion),
	tostring(latestTreeVersion)
))

local function reportPopups(tag)
	local messages = {}
	if mainObject and mainObject.main and type(mainObject.main.popups) == "table" then
		for idx, popup in ipairs(mainObject.main.popups) do
			local title = popup and (popup.title or popup.caption or popup.heading or ("popup#" .. tostring(idx)))
			local msg = popup and (popup.text or popup.msg or popup.promptMsg or popup.body or "")
			if title or msg then
				local entry = string.format("%s: %s", tostring(title), tostring(msg))
				messages[#messages + 1] = entry
				io.stderr:write(string.format("[oracle:%s] Popup -> %s\n", tag, entry))
			end
		end
	end
	if launch and launch.promptMsg and launch.promptMsg ~= "" then
		messages[#messages + 1] = tostring(launch.promptMsg)
		io.stderr:write(string.format("[oracle:%s] launch.promptMsg -> %s\n", tag, tostring(launch.promptMsg)))
	end
	return messages
end

local function evaluateBuildXml(xmlContent, meta)
	local tag = (meta and meta.id) or "OracleBuild"
	if common and common.xml and common.xml.ParseXML then
		local parsed, parseErr = common.xml.ParseXML(xmlContent)
		if not parsed then
			io.stderr:write(string.format("[oracle:%s] common.xml.ParseXML failed: %s\n", tag, tostring(parseErr)))
			error(string.format("common.xml.ParseXML failed for %s: %s", tag, tostring(parseErr)))
		end
	end

	if mainObject and mainObject.main then
		mainObject.main.popups = {}
	end
	if launch and launch.promptMsg then
		launch.promptMsg = nil
	end

	loadBuildFromXML(xmlContent, tag)
	runCallback("OnFrame")
	runCallback("OnFrame")

	if mainObject and mainObject.main and mainObject.main.modes then
		build = mainObject.main.modes["BUILD"] or build
	end
	if build and build.calcsTab and build.calcsTab.BuildOutput then
		build.calcsTab:BuildOutput()
	end

	local popups = reportPopups(tag)

	local env = build and build.calcsTab and build.calcsTab.mainEnv
	local output = (build and build.calcsTab and build.calcsTab.mainOutput)
		or (env and env.player and env.player.output)
		or {}
	local mainSkill = env and env.player and env.player.mainSkill or {}
	local activeEffect = mainSkill.activeEffect and mainSkill.activeEffect.grantedEffect or {}
	local activeSkillId = tostring(activeEffect.id or "Unknown")
	local activeSkillName = tostring(activeEffect.name or "Unknown")
	local socketGroupCount = (build and build.skillsTab and type(build.skillsTab.socketGroupList) == "table")
		and #build.skillsTab.socketGroupList
		or -1
	local charClassName = (build and build.spec and (build.spec.curClassName or build.spec.curClassId)) or "Unknown"
	local ascendName = (build and build.spec and (build.spec.curAscendClassName or build.spec.curAscendClassId)) or "None"
	local charLevel = (build and build.characterLevel) or -1

	local avgHit = num(output.AverageDamage or output.AverageHit, 0)
	local totalDps = num(output.TotalDPS or output.CombinedDPS, 0)
	local life = num(output.Life, 0)
	local mana = num(output.Mana, 0)
	local es = num(output.EnergyShield, 0)
	local spirit = num(output.Spirit, 0)

	local activeLevel = (mainSkill.activeEffect and mainSkill.activeEffect.level) or 0
	local enemyModDB = env and env.enemyDB
	local enemyLightRes = (enemyModDB and enemyModDB.Sum and enemyModDB:Sum("BASE", nil, "LightningResist", "ElementalResist")) or 0
	local minHit = num(output.MinHit, 0)
	local maxHit = num(output.MaxHit, 0)
	local evadeChance = num(output.EvadeChance, 0)

	io.stderr:write(string.format(
		"[oracle:%s] level=%s class=%s ascend=%s groups=%d skill=%s@%d DPS=%.2f avgHit=%.2f minMax=%.0f..%.0f enemyLRes=%s Life=%.0f Mana=%.0f ES=%.0f Spirit=%.0f evade=%.2f%% deflect=%.2f%%\n",
		tag,
		tostring(charLevel),
		tostring(charClassName),
		tostring(ascendName),
		socketGroupCount,
		activeSkillId,
		tonumber(activeLevel) or 0,
		totalDps,
		avgHit,
		minHit,
		maxHit,
		tostring(enemyLightRes),
		life,
		mana,
		es,
		spirit,
		evadeChance,
		num(output.DeflectChance, 0)
	))
	if output.Minion then
		io.stderr:write(string.format(
			"[oracle:%s] Minion: life=%.0f totalDps=%.2f fullDps=%.2f\n",
			tag,
			num(output.Minion.Life, 0),
			num(output.Minion.TotalDPS or output.Minion.CombinedDPS, 0),
			num(output.FullDPS, 0)
		))
	end

	if xmlContent:find("<Gem ", 1, true) and activeSkillId == "MeleeUnarmedPlayer" then
		local outKeys = {}
		for k in pairs(output) do
			outKeys[#outKeys + 1] = tostring(k)
		end
		table.sort(outKeys)
		local sampleKeys = {}
		for idx = 1, math.min(#outKeys, 25) do
			sampleKeys[#sampleKeys + 1] = outKeys[idx]
		end
		io.stderr:write(string.format(
			"[oracle:%s] FATAL fallback diag: liveTargetVersion=%s build.targetVersion=%s abortSave=%s popups=%d outputKeys=%s\n",
			tag,
			tostring(liveTargetVersion),
			tostring(build and build.targetVersion),
			tostring(build and build.abortSave),
			#popups,
			table.concat(sampleKeys, ",")
		))
		error(string.format(
			"Build '%s' fell back to MeleeUnarmedPlayer despite containing <Gem> elements (popups=%d)",
			tag,
			#popups
		))
	end

	return {
		pob2Commit = POB2_COMMIT,
		rungId = meta and meta.id or nil,
		name = meta and meta.name or nil,
		averageHit = avgHit,
		castRate = num(output.Speed, 0),
		castTime = num(output.Time, 0),
		critChance = num(output.CritChance, 0),
		critEffect = num(output.CritEffect, 1),
		critMultiplier = num(output.CritMultiplier, 1),
		hitChance = num(output.HitChance, 100),
		accuracy = num((output.MainHand and output.MainHand.Accuracy) or output.Accuracy, 0),
		manaCost = num(output.ManaCost, 0),
		numberOfChains = num(output.ChainMax or output.BeamChainCountMax, 0),
		totalDps = totalDps,
		combinedDps = num(output.CombinedDPS, totalDps),
		igniteDps = num(output.IgniteDPS, 0),
		bleedDps = num(output.BleedDPS, 0),
		poisonDps = num(output.PoisonDPS, 0),
		lightningMin = num(output.LightningMin, 0),
		lightningMax = num(output.LightningMax, 0),
		fireMin = num(output.FireMin, 0),
		fireMax = num(output.FireMax, 0),
		coldMin = num(output.ColdMin, 0),
		coldMax = num(output.ColdMax, 0),
		physicalMin = num(output.PhysicalMin, 0),
		physicalMax = num(output.PhysicalMax, 0),
		chaosMin = num(output.ChaosMin, 0),
		chaosMax = num(output.ChaosMax, 0),
		str = num(output.Str, 0),
		dex = num(output.Dex, 0),
		int = num(output.Int, 0),
		life = num(output.Life, 0),
		mana = num(output.Mana, 0),
		energyShield = num(output.EnergyShield, 0),
		spirit = num(output.Spirit, 0),
		spiritReserved = num(output.SpiritReserved or (num(output.Spirit, 0) - num(output.SpiritUnreserved, num(output.Spirit, 0))), 0),
		spiritUnreserved = num(output.SpiritUnreserved, num(output.Spirit, 0)),
		fireResist = num(output.FireResist, 0),
		coldResist = num(output.ColdResist, 0),
		lightningResist = num(output.LightningResist, 0),
		chaosResist = num(output.ChaosResist, 0),
		ehp = num(output.TotalEHP or output.EHP, 0),
		armour = num(output.Armour, 0),
		evasion = num(output.Evasion, 0),
		evadeChance = evadeChance,
		blockChance = num(output.BlockChance, 0),
		enemyLightningResist = enemyLightRes,
		maxHitPhysical = num(output.PhysicalMaximumHitTaken, 0),
		maxHitFire = num(output.FireMaximumHitTaken, 0),
		maxHitCold = num(output.ColdMaximumHitTaken, 0),
		maxHitLightning = num(output.LightningMaximumHitTaken, 0),
		maxHitChaos = num(output.ChaosMaximumHitTaken, 0),
		activeSkillLevel = tonumber(activeLevel) or 0,
		activeSkillName = activeSkillName,
		activeSkillId = activeSkillId,
		deflectionRating = num(output.DeflectionRating, 0),
		deflectChance = num(output.DeflectChance, 0),
		deflectEffect = num(output.DeflectEffect, 40),
		lifeRegen = num(output.LifeRegenRecovery, 0),
		manaRegen = num(output.ManaRegenRecovery, 0),
		energyShieldRegen = num(output.EnergyShieldRegenRecovery, 0),
		movementSpeed = (num(output.EffectiveMovementSpeedMod, 1) - 1) * 100,
		stunThreshold = num(output.StunThreshold, 0),
		ailmentThreshold = num(output.AilmentThreshold, 0),
		fullDps = num(output.FullDPS, 0),
		minionTotalDps = (output.Minion and num(output.Minion.TotalDPS or output.Minion.CombinedDPS, 0)) or 0,
		minionLife = (output.Minion and num(output.Minion.Life, 0)) or 0,
	}
end

local function parseArgs(args)
	local opts = {
		corpus = nil,
		outDir = nil,
		outFile = nil,
		inputPath = os.getenv("BUILD_XML"),
		corpusMode = false,
	}

	local i = 1
	while i <= #args do
		local a = args[i]
		if a == "--corpus" then
			opts.corpusMode = true
			if args[i + 1] and not args[i + 1]:match("^%-%-") then
				opts.corpus = args[i + 1]
				i = i + 1
			end
		elseif a == "--out-dir" then
			opts.outDir = args[i + 1]
			i = i + 1
		elseif a == "--out" then
			opts.outFile = args[i + 1]
			i = i + 1
		elseif not opts.inputPath or opts.inputPath == "" then
			opts.inputPath = a
		end
		i = i + 1
	end

	if not opts.inputPath and not opts.corpusMode then
		opts.corpusMode = true
	end

	return opts
end

local function defaultCorpusPath()
	local candidates = {
		os.getenv("CORPUS_MANIFEST"),
		"/workspace/oracle/corpus/ladder.json",
		"../oracle/corpus/ladder.json",
	}
	for _, p in ipairs(candidates) do
		if p and p ~= "" and fileExists(p) then
			return p
		end
	end
	return "../oracle/corpus/ladder.json"
end

local function defaultGoldenDir(corpusPath)
	if corpusPath:match("^/workspace/") then
		return "/workspace/oracle/golden"
	end
	return "../oracle/golden"
end

local function runCorpusMode(opts)
	if not okJson or not cjson then
		io.stderr:write("Error: lua-cjson is required for --corpus mode.\n")
		os.exit(1)
	end

	local manifestPath = opts.corpus or defaultCorpusPath()
	local raw, err = readFile(manifestPath)
	if not raw then
		io.stderr:write("Failed to open corpus manifest '" .. tostring(manifestPath) .. "': " .. tostring(err) .. "\n")
		os.exit(1)
	end

	local manifest = cjson.decode(raw)
	local outDir = opts.outDir or defaultGoldenDir(manifestPath)
	ensureDir(outDir)

	local manifestDir = manifestPath:match("^(.*)/[^/]+$") or "."
	local entries = {}
	if type(manifest.rungs) == "table" then
		for _, item in ipairs(manifest.rungs) do
			entries[#entries + 1] = item
		end
	end
	if type(manifest.communityBuilds) == "table" then
		for _, item in ipairs(manifest.communityBuilds) do
			entries[#entries + 1] = item
		end
	end

	local generated = 0
	local skipped = 0

	for _, entry in ipairs(entries) do
		local id = tostring(entry.id or ("entry-" .. tostring(generated + skipped + 1)))
		local xmlContent = nil

		if type(entry.xml) == "string" and entry.xml ~= "" then
			xmlContent = entry.xml
		elseif type(entry.xmlPath) == "string" and entry.xmlPath ~= "" then
			local resolved = entry.xmlPath:match("^/") and entry.xmlPath or (manifestDir .. "/" .. entry.xmlPath)
			local content, readErr = readFile(resolved)
			if not content then
				io.stderr:write(string.format("[oracle] Failed to read %s (%s): %s\n", id, resolved, tostring(readErr)))
				os.exit(1)
			end
			xmlContent = content
		elseif type(entry.code) == "string" and entry.code ~= "" then
			xmlContent = decodePobCodeToXml(entry.code)
		end

		if not xmlContent then
			skipped = skipped + 1
			io.stderr:write(string.format("[oracle] Skipping '%s' (status=%s; awaiting PoB 2 export)\n", id, tostring(entry.status or "placeholder")))
		else
			local snap = evaluateBuildXml(xmlContent, { id = id, name = entry.name })
			local outPath = outDir .. "/" .. id .. ".json"
			local okWrite, writeErr = writeFile(outPath, serializeSnapshot(snap))
			if not okWrite then
				io.stderr:write(string.format("[oracle] Failed writing %s: %s\n", outPath, tostring(writeErr)))
				os.exit(1)
			end
			generated = generated + 1
			io.stderr:write(string.format("[oracle] Wrote %s (DPS=%.2f, Life=%.0f, Mana=%.0f, ES=%.0f)\n", outPath, snap.totalDps, snap.life, snap.mana, snap.energyShield))
		end
	end

	realPrint(string.format('{"corpus":"%s","outDir":"%s","generated":%d,"skipped":%d}', manifestPath, outDir, generated, skipped))
end

local function runSingleMode(opts)
	local content
	if opts.inputPath == "-" then
		content = io.read("*a")
	else
		local readErr
		content, readErr = readFile(opts.inputPath)
		if not content then
			io.stderr:write("Failed to open build input '" .. tostring(opts.inputPath) .. "': " .. tostring(readErr) .. "\n")
			os.exit(1)
		end
	end

	local trimmed = content:match("^%s*(.-)%s*$")
	local xmlContent = trimmed:match("^<") and content or decodePobCodeToXml(trimmed)
	local snapshot = evaluateBuildXml(xmlContent, nil)
	local jsonOut = serializeSnapshot(snapshot)

	if opts.outFile and opts.outFile ~= "" then
		local okWrite, writeErr = writeFile(opts.outFile, jsonOut)
		if not okWrite then
			io.stderr:write("Failed to write output '" .. opts.outFile .. "': " .. tostring(writeErr) .. "\n")
			os.exit(1)
		end
	else
		realPrint(jsonOut)
	end
end

local opts = parseArgs(cliArgs)
if opts.corpusMode then
	runCorpusMode(opts)
else
	runSingleMode(opts)
end
