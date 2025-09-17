#! /usr/bin/env node
'use strict'

const fs = require('fs')
const util = require('util');
const options = require('./options');
const exec = util.promisify(require('child_process').exec);
const commandExists = require('command-exists');
const colors = require('./colors');

if (options.help) {
	return false;
}

if (!options.src) {
	console.log(`${colors.FgYellow}Path to clip is required. EX: ${colors.FgGreen} clip2gif myfile.mp4`);
	return false;
}

if (options.protect) {
	if (fs.existsSync(options.src)) {
		console.log(`
			${colors.FgYellow}File already exist and command was ran with protect flag, process aborted! \n${options.src}
			${colors.FgYellow}Either rename file or run without protect flag to overwrite exiting files.
		`);
		return false;
	};
}

const size = {
	start: 0,
	end: 0
};
const filename = options.src.split("/").pop().replace(/\.(.*)/, '');
const smFilename = `${filename}_COMPRESSED.mp4`;
const hasPath = options.src.match(/.*\//);
let output = hasPath ? hasPath[0] : '';
const outputClipFilename = `${output}${smFilename}`;

if(options.outputDir) {
	output = options.outputDir.replace(/\/?$/, '/');
	if (!fs.existsSync(output)){
		fs.mkdirSync(output);
	}
}

function log(arr) {
	console.log(arr.join('\n'));
}

function getFileSize(path) {
	const stats = fs.statSync(path);
	return (stats.size / 1000000.0).toFixed(2);
}

async function compressToTargetSize(inputFile, outputFile, targetSizeMB, speed = '1') {
	const maxAttempts = 10;
	const tolerance = 0.1;
	
	let crf = 23;
	let maxrate = '2M';
	let bufsize = '4M';
	
	console.log(`${colors.FgCyan}🎯 Targeting file size: ${colors.FgYellow}${targetSizeMB}MB`);
	
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		console.log(`${colors.FgMagenta}Attempt ${attempt}/${maxAttempts} - CRF: ${crf}, Maxrate: ${maxrate}`);
		
		try {
			const command = `ffmpeg -y -i "${inputFile}" -vcodec h264 -an -filter:v "setpts=PTS/${speed}" -crf ${crf} -maxrate ${maxrate} -bufsize ${bufsize} "${outputFile}"`;
			
			await exec(command);
			
			const currentSize = parseFloat(getFileSize(outputFile));
			const difference = Math.abs(currentSize - targetSizeMB);
			
			console.log(`${colors.FgYellow}📏 Current size: ${currentSize}MB (target: ${targetSizeMB}MB, diff: ${difference.toFixed(2)}MB)`);
			
			if (difference <= tolerance) {
				console.log(`${colors.FgGreen}✅ Target size achieved within tolerance!`);
				return currentSize;
			}
			
			if (currentSize > targetSizeMB) {
				crf = Math.min(crf + 3, 51);
				const currentMaxrate = parseInt(maxrate.replace('M', ''));
				maxrate = Math.max(currentMaxrate - 200, 100) + 'k';
			} else {
				crf = Math.max(crf - 2, 0);
				const currentMaxrate = maxrate.includes('k') ? 
					parseInt(maxrate.replace('k', '')) / 1000 : 
					parseInt(maxrate.replace('M', ''));
				maxrate = Math.min(currentMaxrate + 0.5, 10) + 'M';
			}
			
			if (attempt === maxAttempts) {
				console.log(`${colors.FgYellow}⚠️  Reached maximum attempts. Final size: ${currentSize}MB`);
				return currentSize;
			}
			
		} catch (error) {
			console.error(`${colors.FgRed}Error in attempt ${attempt}: ${error.message}`);
			if (attempt === maxAttempts) {
				throw error;
			}
		}
	}
}

async function createGIFToTargetSize(inputFile, outputFile, targetSizeMB, duration) {
	const maxAttempts = 10;
	const tolerance = 0.1;
	
	let fps = 15;
	let scale = 600;
	
	console.log(`${colors.FgCyan}🎯 Targeting GIF size: ${colors.FgYellow}${targetSizeMB}MB`);
	
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		console.log(`${colors.FgMagenta}GIF Attempt ${attempt}/${maxAttempts} - FPS: ${fps}, Scale: ${scale}`);
		
		try {
			const command = `ffmpeg -y -ss 0 -t ${duration} -i "${inputFile}" -vf "fps=${fps},scale=${scale}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" -loop 0 "${outputFile}"`;
			
			await exec(command);
			
			const currentSize = parseFloat(getFileSize(outputFile));
			const difference = Math.abs(currentSize - targetSizeMB);
			
			console.log(`${colors.FgYellow}📏 Current GIF size: ${currentSize}MB (target: ${targetSizeMB}MB, diff: ${difference.toFixed(2)}MB)`);
			
			if (difference <= tolerance) {
				console.log(`${colors.FgGreen}✅ Target GIF size achieved within tolerance!`);
				return currentSize;
			}
			
			if (currentSize > targetSizeMB) {
				if (difference > 1.0 && scale > 400) {
					scale = Math.max(scale - 100, 300);
				} else if (difference > 0.5 && fps > 10) {
					fps = Math.max(fps - 2, 8);
				} else if (scale > 300) {
					scale = Math.max(scale - 50, 300);
				} else {
					fps = Math.max(fps - 1, 8);
				}
			} else {
				if (difference > 1.0 && scale < 700) {
					scale = Math.min(scale + 100, 800);
				} else if (difference > 0.5 && fps < 18) {
					fps = Math.min(fps + 2, 20);
				} else if (fps < 20) {
					fps = Math.min(fps + 1, 20);
				} else if (scale < 800) {
					scale = Math.min(scale + 25, 800);
				}
			}
			
			if (attempt === maxAttempts) {
				console.log(`${colors.FgYellow}⚠️  Reached maximum GIF attempts. Final size: ${currentSize}MB`);
				return currentSize;
			}
			
		} catch (error) {
			console.error(`${colors.FgRed}Error in GIF attempt ${attempt}: ${error.message}`);
			if (attempt === maxAttempts) {
				throw error;
			}
		}
	}
}

function run() {
	commandExists('ffmpeg')
		.then(function (command) {
			reduceFileSizeAndCreateGIF();
		}).catch(function () {
			console.error(`${colors.FgCyan}Please install ffmpeg from https://www.ffmpeg.org/download.html or install using Homebrew, brew install ffmpeg`)
		});
}

async function reduceFileSizeAndCreateGIF() {
	try {
		const fileSize = getFileSize(options.src);
		size.start = fileSize;

		log([
			`${colors.FgCyan}Creating compressed clip started...`,
			`👉 Current file size: ${colors.FgYellow}${fileSize}MB`
			]
		);
		
		let outputFileSize;
		
		await exec(`ffmpeg -y -i "${options.src}" -vcodec h264 -an -filter:v "setpts=PTS/${options.speed}" -acodec aac "${outputClipFilename}"`);
		outputFileSize = getFileSize(outputClipFilename);

		size.end = outputFileSize;

		log([
			`${colors.FgCyan}Creating compressed clip complete. ✅`,
			`${colors.FgCyan}👉 Compressed file size: ${colors.FgGreen}${outputFileSize}MB`,
			`${colors.FgYellow}🎬 ${outputClipFilename}`
			]
		);
		
		const difference = size.start - size.end
		const savings = difference > 0 ? `-${difference.toFixed(2)}MB` : `+${Math.abs(difference).toFixed(2)}MB`;
		log([`${colors.FgGreen}`,
			`┌─────── File Size ${difference > 0 ? 'Savings' : 'Change'}! ───────┐`,
			`	   ${savings} ${difference > 0 ? '🤟' : '📈'}`,
			`└──────────────────────────────────┘`,
			``
		]);
		
		if(!options.clipOnly) {
			createGIF();
		}
	} catch (e) {
		console.error(`${colors.FgYellow}${e}`);
	}
}

async function createGIF() {
	await exec(`ffprobe -i ${options.src} -show_entries format=duration -v quiet -of csv="p=0"`).then(async ({stdout}) => {
		const MAX_DURATION = 30;
		const fileDuration = ++stdout;
		const reduceDuration = fileDuration > MAX_DURATION;
		const duration = reduceDuration ? MAX_DURATION : fileDuration.toFixed(0);
		const outputGifFilename = `${output}${filename}.gif`;
		
		if(reduceDuration) {
			console.log(`${colors.FgYellow}⚠️  GIF duration is limited to ${MAX_DURATION} seconds! Keep it short!\n`)
		}
		
		console.log(`${colors.FgMagenta}Creating GIF started...`);
		
		try {
			if (options.targetSize) {
				await createGIFToTargetSize(outputClipFilename, outputGifFilename, options.targetSize, duration);
			} else {
				await exec(`ffmpeg -y -ss 0 -t ${duration} -i ${outputClipFilename} -vf "fps=20,scale=800:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" -loop 0 ${outputGifFilename}`);
			}
			
			const gifSize = getFileSize(outputGifFilename);
			log([
				`${colors.FgMagenta}Creating GIF complete. ✅`,
				`${colors.FgMagenta}📏 Final GIF size: ${colors.FgGreen}${gifSize}MB`,
				`${colors.FgYellow}🖼  ${outputGifFilename} \n`,
				`${colors.FgCyan}Enjoy! 🍔`
			]);

			if(!options.saveClip) {
				console.log(`${colors.FgCyan}Cleaning up...`);
				exec(`rm -rf ${outputClipFilename}`).then(() => {
					log([
						'Compressed clip deleted.',
						'Clean up complete.'
					]);
				});
			}
		} catch (error) {
			console.error(`${colors.FgRed}GIF creation failed: ${error.message}`);
		}
	})
}

run();
