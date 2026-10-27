-- Headless PoB 2 Oracle Runner
-- Ported from src/HeadlessWrapper.lua @ bb52d6b368307457eb9c54bb13f1829993d390b1
--
-- Usage:
--   luajit run.lua /path/to/build.xml
--   BUILD_XML=/path/to/build.xml luajit run.lua
--
-- Loads a Path of Building 2 XML build, executes the full calculation pass,
-- and prints a single JSON object matching CalcSnapshot metrics to stdout.

package.path = "./?.lua;./?/init.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path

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

local xmlPath = arg and arg[1] or os.getenv("BUILD_XML")
if not xmlPath or xmlPath == "" then
	io.stderr:write("Usage: luajit run.lua <build.xml>\n")
	os.exit(1)
end

local xmlContent
if xmlPath == "-" then
	xmlContent = io.read("*a")
else
	local f, err = io.open(xmlPath, "r")
	if not f then
		io.stderr:write("Failed to open build XML '" .. tostring(xmlPath) .. "': " .. tostring(err) .. "\n")
		os.exit(1)
	end
	xmlContent = f:read("*a")
	f:close()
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

dofile("HeadlessWrapper.lua")

loadBuildFromXML(xmlContent, "OracleBuild")
runCallback("OnFrame")

local env = build and build.calcsTab and build.calcsTab.mainEnv
local output = env and env.player and env.player.output or {}
local mainSkill = env and env.player and env.player.mainSkill or {}
local activeEffect = mainSkill.activeEffect and mainSkill.activeEffect.grantedEffect or {}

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

local snapshot = {
	pob2Commit = "bb52d6b368307457eb9c54bb13f1829993d390b1",
	totalDps = num(output.TotalDPS or output.CombinedDPS, 0),
	averageHit = num(output.AverageHit, 0),
	averageDamage = num(output.AverageDamage or output.AverageHit, 0),
	castRate = num(output.Speed, 0),
	castTime = num(output.Time, 0),
	critChance = num(output.CritChance, 0),
	critEffect = num(output.CritEffect, 1),
	critMultiplier = num(output.CritMultiplier, 1),
	hitChance = num(output.HitChance, 100),
	manaCost = num(output.ManaCost, 0),
	numberOfChains = num(output.ChainMax or output.BeamChainCountMax, 0),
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
	activeSkillName = tostring(activeEffect.name or "Arc"),
	activeSkillId = tostring(activeEffect.id or "ArcPlayer"),
}

local orderedKeys = {
	"pob2Commit",
	"totalDps",
	"averageHit",
	"averageDamage",
	"castRate",
	"castTime",
	"critChance",
	"critEffect",
	"critMultiplier",
	"hitChance",
	"manaCost",
	"numberOfChains",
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
	"activeSkillName",
	"activeSkillId",
}

local jsonLines = { "{" }
for i, k in ipairs(orderedKeys) do
	local v = snapshot[k]
	local serializedVal
	if type(v) == "string" then
		serializedVal = escapeJsonString(v)
	else
		serializedVal = tostring(v)
	end
	local comma = (i < #orderedKeys) and "," or ""
	table.insert(jsonLines, string.format('  "%s": %s%s', k, serializedVal, comma))
end
table.insert(jsonLines, "}")

realPrint(table.concat(jsonLines, "\n"))
