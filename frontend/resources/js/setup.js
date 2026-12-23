let emptyRepo;
let proposedPath;

function advanceToPersonForm() {
	replace('#phase-open-repo', '#phase-repo-person');
	const progress = $('.progress-bar');
	progress.style.width = '75%';
	progress.setAttribute('aria-valuenow', '75');
	progress.setAttribute('aria-label', '第 2 步，共 2 步');
	progress.firstElementChild.textContent = '第 2 步，共 2 步';
	$('#continue').innerHTML = `
	<svg xmlns="http://www.w3.org/2000/svg" class="icon icon-tabler icon-tabler-device-floppy" width="24" height="24" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round">
		<path stroke="none" d="M0 0h24v24H0z" fill="none"></path>
		<path d="M6 4h10l4 4v10a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2"></path>
		<circle cx="12" cy="14" r="2"></circle>
		<polyline points="14 4 14 8 8 8 8 4"></polyline>
	</svg>
	保存并打开`;

	new TomSelect("[name=email]",{
		persist: false,
		create: true,
		createOnBlur: true
	});
	new TomSelect("[name=phone]",{
		persist: false,
		create: true,
		createOnBlur: true
	});
}

// TODO: Presumably, these handlers will need to be generalized if we ever want to reuse our filepicker modal
on('show.bs.modal', '#modal-timeline-folder', async event => {
	const filePicker = await newFilePicker("repo", {
		only_dirs: true
	});
	filePicker.classList.add('fw-normal');
	
	const container = $('.modal-body', event.target);
	container.innerHTML = '';
	container.append(filePicker);
});

on('selection', '#modal-timeline-folder .file-picker', event => {
	if (event.target.selected().length == 1) {
		$('#select-timeline-folder').innerText = "使用所选文件夹";
	} else {
		$('#select-timeline-folder').innerText = "选择当前文件夹";
	}
});

on('click', '#select-timeline-folder', event => {
	let selectedDirs = $('#modal-timeline-folder .file-picker').selected();
	if (!selectedDirs.length) {
		const currentPath = $('#modal-timeline-folder .file-picker-path').value;
		if (currentPath) {
			selectedDirs = [currentPath];
		}
	}
	if (selectedDirs.length != 1) {
		return;
	}
	$('#repo-path').value = selectedDirs[0];
});

on('keydown', '#repo-path, #phase-repo-person [name=name]', event => {
	if (event.key === 'Enter' && !event.isComposing) $('#continue').click();
});

async function withSetupFeedback(operation) {
	const button = $('#continue');
	const error = $('#setup-error');
	if (button.disabled) return;
	button.disabled = true;
	error.textContent = '';
	try {
		await operation();
	} catch {
		error.textContent = '操作未完成。请检查本地服务、文件夹路径和读写权限后重试。';
	} finally {
		button.disabled = false;
	}
}

on('click', '#continue', () => withSetupFeedback(async () => {
	if (isVisible('#phase-open-repo')) {
		const path = $('#repo-path').value.trim();
		if (!path) {
			$('#setup-error').textContent = '请选择或粘贴资料库文件夹路径。';
			$('#repo-path').focus();
			return;
		}
		try {
			const repo = await openRepository(path, false);
			if (await app.RepositoryIsEmpty(repo.instance_id)) {
				emptyRepo = repo;
				advanceToPersonForm();
				return;
			}
			await navigateSPA('/', true);
		} catch (e) {
			const assessment = e.error?.data;
			if (!assessment?.timeline_can_be_created || assessment.has_timeline) throw e;
			proposedPath = assessment.timeline_path;
			$('#new-repo-path').textContent = proposedPath;
			bootstrap.Modal.getOrCreateInstance('#modal-create-confirm').show();
		}
		return;
	}

	const name = $('#phase-repo-person [name=name]');
	if (!name.value.trim()) {
		$('#setup-error').textContent = '请填写名字或昵称。';
		name.focus();
		return;
	}
	const attributes = [];
	for (const [field, key] of [['email', 'email_address'], ['phone', 'phone_number']]) {
		for (const value of $(`[name=${field}]`).tomselect.getValue().split(',').map(v => v.trim()).filter(Boolean)) {
			attributes.push({ name: key, value, identifying: true });
		}
	}
	const birth = ['year', 'month', 'day'].map(part => $(`[name=dob-${part}]`).value);
	if (birth.some(Boolean)) {
		const [year, month, day] = birth.map(Number);
		const date = new Date(year, month, day);
		if (!birth.every(Boolean) || date.getMonth() !== month || date.getDate() !== day) {
			$('#setup-error').textContent = '请选择完整、有效的出生日期，或将年月日全部留空。';
			return;
		}
		attributes.push({ name: 'birth_date', value: date });
	}
	const place = $('[name=birth_place]').value.trim();
	if (place) attributes.push({ name: 'birth_place', value: place });

	// Apply settings first so a failed settings request can't create duplicate profiles on retry.
	const id = emptyRepo.instance_id;
	await app.ChangeSettings({ Timelines: { [id]: { semantic_features: $('#semantic-features').checked } } });
	if (await app.RepositoryIsEmpty(id)) {
		await app.AddEntity(id, { type: 'person', name: name.value.trim(), attributes });
	}
	await updateRepoOwners(true);
	await navigateSPA('/', true);
}));

on('click', '#create-repo', () => withSetupFeedback(async () => {
	emptyRepo = await openRepository(proposedPath, true);
	advanceToPersonForm();
}));
